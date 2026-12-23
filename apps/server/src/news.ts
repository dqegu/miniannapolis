import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import { LIFE_AREAS, type NewsEngine, type NewsExtras, type NewsStory, type NewsEpisode, type NewsSegment, type NewsSegmentId, type NewsSettings, type NewsStage, type NewsState } from '@ma/shared';
import { MODEL, aiReady, claude } from './ai.ts';
import { assembleVoice, mix, readWav, toMono, trimSilence, writeWav, type VoicePiece } from './audio.ts';
import { cloneInstalled, cloneReady, cloneSpeak, getProfile as getVoiceProfile } from './voice.ts';
import { rmSync } from 'node:fs';
import { getCalendar } from './calendar/sync.ts';
import { db, DB_PATH } from './db.ts';
import { hqState } from './hq.ts';
import { getPlan, localDate } from './plans.ts';
import { currentSprint, getDoc, getProfile, listActions, listGoals, setDoc, weekOf } from './townhall.ts';

const run = promisify(execFile);

db.exec(`
  CREATE TABLE IF NOT EXISTS news_episode (
    date        TEXT PRIMARY KEY,
    status      TEXT NOT NULL,
    stage       TEXT,
    segments    TEXT NOT NULL DEFAULT '[]',
    extras      TEXT NOT NULL DEFAULT '{}',
    progress    TEXT,
    audio       TEXT,
    duration    REAL,
    voice       TEXT,
    error       TEXT,
    attempts    INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS news_vote (
    story_id TEXT PRIMARY KEY,
    source   TEXT NOT NULL,
    headline TEXT NOT NULL,
    vote     INTEGER NOT NULL,
    at       TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

for (const col of ["extras TEXT NOT NULL DEFAULT '{}'", 'progress TEXT']) {
  try { db.exec(`ALTER TABLE news_episode ADD COLUMN ${col}`); } catch { /* already there */ }
}

const AUDIO_DIR = join(dirname(DB_PATH), 'news');
const AUDIO_FILE = /^\d{4}-\d{2}-\d{2}(-[a-z0-9]{6})?\.m4a$|^preview-[a-z0-9]{8}\.m4a$/;

// ---------------------------------------------------------------- settings & voices

const DEFAULTS: NewsSettings = { auto: true, time: '05:30', minutes: 5, engine: 'anna', voice: 'Samantha', music: true, rate: 180, place: { name: 'London', lat: 51.5072, lon: -0.1276 } };
export const getSettings = (): NewsSettings => ({ ...DEFAULTS, ...getDoc<Partial<NewsSettings>>('news_settings', {}) });
/** Settings with the voice resolved to an installed one, for the UI. */
const settingsForUi = async () => { const s = getSettings(); return { ...s, voice: await resolveVoice(s.voice) }; };

export async function saveSettings(p: Partial<NewsSettings> & { placeName?: string }): Promise<NewsSettings> {
  const cur = getSettings();
  const next: NewsSettings = {
    auto: p.auto === undefined ? cur.auto : !!p.auto,
    time: typeof p.time === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(p.time) ? p.time : cur.time,
    minutes: [3, 5, 8, 10].includes(Number(p.minutes)) ? Number(p.minutes) : cur.minutes,
    engine: p.engine === 'anna' || p.engine === 'mac' ? p.engine : cur.engine,
    voice: typeof p.voice === 'string' && (await listVoices()).includes(p.voice) ? p.voice : cur.voice,
    music: p.music === undefined ? cur.music : !!p.music,
    rate: Number(p.rate) >= 130 && Number(p.rate) <= 240 ? Math.round(Number(p.rate)) : cur.rate,
    place: cur.place,
  };
  // A new weather place is looked up by name (Open-Meteo's free geocoder).
  if (p.placeName?.trim() && p.placeName.trim() !== cur.place.name) {
    const r = await fetch(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&name=${encodeURIComponent(p.placeName.trim().slice(0, 80))}`, { signal: AbortSignal.timeout(10_000) });
    const hit = ((await r.json()) as { results?: Array<{ name: string; latitude: number; longitude: number; country?: string }> }).results?.[0];
    if (!hit) throw new Error(`Couldn't find a place called “${p.placeName.trim()}”`);
    next.place = { name: hit.country && hit.country !== 'United Kingdom' ? `${hit.name}, ${hit.country}` : hit.name, lat: hit.latitude, lon: hit.longitude };
  }
  setDoc('news_settings', next);
  return next;
}

export const canSpeak = () => process.platform === 'darwin' && existsSync('/usr/bin/say') && existsSync('/usr/bin/afconvert');

let voiceCache: string[] | null = null;
const NOVELTY = /^(Albert|Bad News|Bahh|Bells|Boing|Bubbles|Cellos|Wobble|Good News|Jester|Organ|Superstar|Trinoids|Whisper|Zarvox|Junior|Ralph|Fred|Grandpa|Grandma|Rocko|Reed|Sandy|Shelley|Eddy)\b/;
export async function listVoices(): Promise<string[]> {
  if (voiceCache) return voiceCache;
  if (!canSpeak()) return (voiceCache = []);
  const { stdout } = await run('/usr/bin/say', ['-v', '?']);
  voiceCache = stdout.split('\n')
    .map((l) => /^(.+?)\s+(en_[A-Z]{2})\s+#/.exec(l))
    .filter((m): m is RegExpExecArray => !!m && !NOVELTY.test(m[1]))
    .map((m) => m[1].trim())
    .filter((v, i, all) => all.indexOf(v) === i);
  return voiceCache;
}

/** Match a saved voice name to an installed one ("Samantha" also matches "Samantha (English (US))"). */
async function resolveVoice(name: string): Promise<string> {
  const voices = await listVoices();
  return voices.find((v) => v === name) ?? voices.find((v) => v.startsWith(`${name} (`)) ?? voices.find((v) => /^Samantha\b/.test(v)) ?? voices[0] ?? name;
}

// ---------------------------------------------------------------- gathering: feeds, weather, Anna's day

interface FeedItem { ref: string; source: string; title: string; url: string; summary: string; date: number | null }
const FEEDS: Array<{ source: string; url: string; group: 'news' | 'science'; take: number }> = [
  { source: 'BBC News', url: 'https://feeds.bbci.co.uk/news/rss.xml', group: 'news', take: 10 },
  { source: 'BBC World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml', group: 'news', take: 8 },
  { source: 'The Guardian', url: 'https://www.theguardian.com/uk/rss', group: 'news', take: 10 },
  { source: 'Guardian World', url: 'https://www.theguardian.com/world/rss', group: 'news', take: 8 },
  { source: 'Google DeepMind', url: 'https://deepmind.google/blog/rss.xml', group: 'science', take: 3 },
  { source: 'OpenAI', url: 'https://openai.com/news/rss.xml', group: 'science', take: 3 },
  { source: 'Import AI', url: 'https://jack-clark.net/feed/', group: 'science', take: 2 },
  { source: 'The Transmitter', url: 'https://www.thetransmitter.org/feed/', group: 'science', take: 5 },
  { source: 'arXiv q-bio.NC', url: 'https://rss.arxiv.org/rss/q-bio.NC', group: 'science', take: 6 },
  { source: 'eLife Neuroscience', url: 'https://elifesciences.org/rss/subject/neuroscience.xml', group: 'science', take: 4 },
  { source: 'PLOS Comp Bio', url: 'https://journals.plos.org/ploscompbiol/feed/atom', group: 'science', take: 4 },
];

const decode = (s: string) => s
  .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  .replace(/<[^>]+>/g, ' ')
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, '&')
  .replace(/<[^>]+>/g, ' ')
  .replace(/\s+/g, ' ').trim();
const tag = (xml: string, name: string) => {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, 'i').exec(xml);
  return m ? decode(m[1]) : '';
};

function parseFeed(xml: string, source: string): Omit<FeedItem, 'ref'>[] {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) ?? [];
  return blocks.map((b) => {
    const link = tag(b, 'link') || /<link[^>]*href="([^"]+)"/i.exec(b)?.[1] || '';
    const when = tag(b, 'pubDate') || tag(b, 'published') || tag(b, 'updated') || tag(b, 'dc:date');
    const t = when ? Date.parse(when) : NaN;
    return { source, title: tag(b, 'title'), url: link.replace(/&amp;/g, '&').trim(), summary: (tag(b, 'description') || tag(b, 'summary') || tag(b, 'content')).slice(0, 320), date: Number.isNaN(t) ? null : t };
  }).filter((i) => i.title && i.url.startsWith('http'));
}

async function fetchText(url: string) {
  const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (MiniAnnapolis news reader)' }, signal: AbortSignal.timeout(15_000) });
  if (!r.ok) throw new Error(`${r.status}`);
  return r.text();
}

async function gatherFeeds(): Promise<{ news: FeedItem[]; science: FeedItem[]; failed: string[] }> {
  const failed: string[] = [];
  const cutoff = Date.now() - 4 * 864e5;
  const results = await Promise.all(FEEDS.map(async (f) => {
    try {
      const items = parseFeed(await fetchText(f.url), f.source).filter((i) => !i.date || i.date > cutoff).slice(0, f.take);
      return items.map((i) => ({ ...i, group: f.group }));
    } catch {
      failed.push(f.source);
      return [];
    }
  }));
  // Hugging Face Daily Papers: the most upvoted recent AI papers.
  let hf: Array<Omit<FeedItem, 'ref'> & { group: 'science' }> = [];
  try {
    const papers = JSON.parse(await fetchText('https://huggingface.co/api/daily_papers')) as Array<{ title: string; summary?: string; paper: { id: string; upvotes?: number; summary?: string } }>;
    hf = papers.sort((a, b) => (b.paper.upvotes ?? 0) - (a.paper.upvotes ?? 0)).slice(0, 6).map((p) => ({
      group: 'science' as const, source: 'Hugging Face Daily Papers', title: p.title, url: `https://huggingface.co/papers/${p.paper.id}`, summary: (p.summary ?? p.paper.summary ?? '').slice(0, 320), date: null,
    }));
  } catch {
    failed.push('Hugging Face Daily Papers');
  }
  const all = [...results.flat(), ...hf];
  // Drop near-duplicate headlines (BBC and BBC World often overlap).
  const seen = new Set<string>();
  const unique = all.filter((i) => {
    const k = i.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 60);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const news = unique.filter((i) => i.group === 'news').map((i, n) => ({ ...i, ref: `N${n + 1}` }));
  const science = unique.filter((i) => i.group === 'science').map((i, n) => ({ ...i, ref: `S${n + 1}` }));
  return { news, science, failed };
}

const WMO: Record<number, string> = {
  0: 'clear skies', 1: 'mostly clear', 2: 'partly cloudy', 3: 'overcast', 45: 'foggy', 48: 'freezing fog', 51: 'light drizzle', 53: 'drizzle', 55: 'heavy drizzle',
  61: 'light rain', 63: 'rain', 65: 'heavy rain', 66: 'freezing rain', 67: 'heavy freezing rain', 71: 'light snow', 73: 'snow', 75: 'heavy snow', 77: 'snow grains',
  80: 'light showers', 81: 'showers', 82: 'heavy showers', 85: 'snow showers', 86: 'heavy snow showers', 95: 'thunderstorms', 96: 'thunderstorms with hail', 99: 'thunderstorms with hail',
};
async function weather(s: NewsSettings, date: string) {
  try {
    const u = `https://api.open-meteo.com/v1/forecast?latitude=${s.place.lat}&longitude=${s.place.lon}&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&timezone=auto&start_date=${date}&end_date=${date}`;
    const d = (JSON.parse(await fetchText(u)) as { daily: { weather_code: number[]; temperature_2m_max: number[]; temperature_2m_min: number[]; precipitation_probability_max: number[]; sunrise: string[]; sunset: string[] } }).daily;
    return `${s.place.name}: ${WMO[d.weather_code[0]] ?? 'mixed weather'}, high ${Math.round(d.temperature_2m_max[0])}°C, low ${Math.round(d.temperature_2m_min[0])}°C, ${d.precipitation_probability_max[0] ?? 0}% chance of rain, sunrise ${d.sunrise[0].slice(11)}, sunset ${d.sunset[0].slice(11)}`;
  } catch {
    return null;
  }
}

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return localDate(d);
};

async function annasWorld(date: string): Promise<string> {
  const parts: string[] = [];
  // Calendar
  try {
    const from = new Date(`${date}T00:00:00`), to = new Date(`${date}T23:59:59`);
    const cal = await getCalendar(from, to);
    const evs = cal.events.filter((e) => (e.allDay ? e.start <= date && e.end > date : e.start.slice(0, 10) <= date && e.end >= from.toISOString())).slice(0, 15);
    parts.push(`## Today's calendar\n${evs.length ? evs.map((e) => `- ${e.allDay ? 'All day' : `${hhmm(e.start)}–${hhmm(e.end)}`}: ${e.title}${e.location ? ` (${e.location})` : ''}`).join('\n') : '- Nothing scheduled'}`);
  } catch {
    parts.push('## Today\'s calendar\n- (calendar unavailable)');
  }
  // Day plan & missions
  const plan = getPlan(date);
  const hq = hqState(date);
  parts.push(`## Today's missions (top 3 first)\n${hq.missions.length ? hq.missions.map((m, i) => `- ${i < 3 ? '★ ' : ''}${m.title}${m.done ? ' (done)' : ''}`).join('\n') : '- No missions planned yet'}${plan.plannedAt ? '' : '\n(She has not done the Clock Tower planning ritual for today yet.)'}`);
  // Yesterday's wins
  const y = hqState(addDays(date, -1));
  const wins = y.missions.filter((m) => m.done);
  if (wins.length) parts.push(`## Yesterday's wins\n${wins.map((m) => `- ${m.title}${m.focusMinutes ? ` (${m.focusMinutes} min focused)` : ''}`).join('\n')}`);
  // Sprint & goals
  const goals = listGoals().filter((g) => g.status === 'active');
  const s = currentSprint(date);
  if (s) {
    const week = weekOf(s, date);
    if (week < 1) {
      const days = Math.round((new Date(`${s.start}T12:00:00`).getTime() - new Date(`${date}T12:00:00`).getTime()) / 864e5);
      parts.push(`## 12-week sprint\nHer sprint starts on ${s.start}, in ${days} day${days === 1 ? '' : 's'}. Sprint goals: ${goals.filter((g) => s.goalIds.includes(g.id)).map((g) => g.title).join('; ') || 'not chosen yet'}.`);
    } else {
      const acts = listActions(s.id);
      const wk = acts.filter((a) => a.week === week);
      const doneAll = acts.filter((a) => a.done).length;
      parts.push(`## 12-week sprint\nWeek ${week} of 12. This week: ${wk.filter((a) => a.done).length} of ${wk.length} actions done. Whole sprint: ${doneAll} of ${acts.length}.\nOpen this week: ${wk.filter((a) => !a.done).map((a) => a.title).join('; ') || 'none'}\nSprint goals: ${goals.filter((g) => s.goalIds.includes(g.id)).map((g) => g.title).join('; ')}`);
    }
  }
  if (goals.length) parts.push(`## Her goals for the year\n${goals.map((g) => `- ${g.title}${g.scene ? ` (scene: ${g.scene})` : ''}`).join('\n')}`);
  // Dream life (for the Dispatch from the Future)
  const p = getProfile();
  const visions = p.areas.filter((a) => a.vision.trim());
  if (p.summary || visions.length) {
    // Rotate which area the dispatch focuses on, day by day.
    const focus = visions.length ? visions[Math.floor(new Date(`${date}T12:00:00`).getTime() / 864e5) % visions.length] : null;
    parts.push(`## Dream Life Profile\nSummary: ${p.summary}\nThemes: ${p.themes.join(', ')}${focus ? `\nToday's dispatch focus: ${LIFE_AREAS.find((a) => a.id === focus.area)!.name}: ${focus.vision}${focus.chapter ? ` (in five years: ${focus.chapter})` : ''}` : ''}`);
  }
  return parts.join('\n\n');
}

function tastes(): string {
  const rows = db.prepare('SELECT source, headline, vote FROM news_vote ORDER BY at DESC LIMIT 200').all() as Array<{ source: string; headline: string; vote: number }>;
  if (!rows.length) return '';
  const bySource = new Map<string, number>();
  for (const r of rows) bySource.set(r.source, (bySource.get(r.source) ?? 0) + r.vote);
  const liked = rows.filter((r) => r.vote > 0).slice(0, 12).map((r) => `- ${r.headline}`);
  const disliked = rows.filter((r) => r.vote < 0).slice(0, 12).map((r) => `- ${r.headline}`);
  return `## Anna's thumbs so far (use these to pick stories she'll care about)\nSource scores: ${[...bySource].map(([s, n]) => `${s} ${n > 0 ? '+' : ''}${n}`).join(', ')}\n${liked.length ? `Liked:\n${liked.join('\n')}\n` : ''}${disliked.length ? `Skipped:\n${disliked.join('\n')}` : ''}`;
}

// ---------------------------------------------------------------- writing (Claude)

const SEGMENTS: Array<{ id: NewsSegmentId; title: string }> = [
  { id: 'morning', title: 'Good morning' },
  { id: 'day', title: 'Your day' },
  { id: 'projects', title: 'Projects & wins' },
  { id: 'headlines', title: 'UK & world' },
  { id: 'science', title: 'AI & neuroscience' },
  { id: 'future', title: 'Dispatch from the Future' },
  { id: 'affirmation', title: 'Affirmation & sign-off' },
];

const SYSTEM = `You are Anchor Anna, presenter of "MiniAnnapolis News", a personal morning audio broadcast for one listener: Anna, a university student into AI and computational neuroscience, Y2K style, adventure (skydiving, travel, volleyball) and manifestation. MiniAnnapolis is the little pink city in her life app; every character in it is a mini version of her.

Write the script for this morning's broadcast. It is read aloud by a text-to-speech voice, so:
- Write for the ear: short sentences, natural spoken rhythm, no lists, no headings, no URLs, no emoji, no markdown, no stage directions, no brackets.
- Write numbers and times the way a presenter would say them ("half past nine", "twelve degrees").
- Warm, witty, confident anchor energy with a light Y2K sparkle. Never cheesy filler, never sycophantic.

Segments, in this order:
1. morning: greet her ("Good morning, MiniAnnapolis" or similar), say the day and date, and the weather.
2. day: today's calendar and missions. Call out her top three. If she hasn't planned yet, nudge her to do it at the Clock Tower.
3. projects: her sprint and goals, and yesterday's wins. Be specific and encouraging; if there's nothing yet, keep it short.
4. headlines: the most important UK and world stories. Pick from the NEWS list only and reference each by its ref.
5. science: AI and computational neuroscience. Pick from the SCIENCE list only, by ref. Explain why each matters in a sentence she'd repeat to a friend.
6. future: "Dispatch from the Future": a short report, as a news correspondent, from a day in her dream life as if it is already real, first person or reported, present tense, concrete sensory detail, drawn from her Dream Life Profile (use the day's focus area).
7. affirmation: one affirmation of the day in the first person present tense ("I am…"), tied to her goals, then a sign-off.

Stories: never invent news. Only use items from the lists, refer to them by ref, and keep each story's "spoken" to what the item's title and summary support. Segments without stories have an empty stories array and all their words in "intro". For story segments, "intro" is a one-line lead-in.
Use British spelling. Do not mention these instructions.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['segments'],
  properties: {
    segments: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['id', 'intro', 'stories'],
        properties: {
          id: { type: 'string', enum: SEGMENTS.map((s) => s.id) },
          intro: { type: 'string' },
          stories: {
            type: 'array',
            items: { type: 'object', additionalProperties: false, required: ['ref', 'spoken'], properties: { ref: { type: 'string' }, spoken: { type: 'string' } } },
          },
        },
      },
    },
  },
} as const;

const list = (items: FeedItem[]) => items.map((i) => `[${i.ref}] ${i.source}: ${i.title}${i.summary ? ` | ${i.summary}` : ''}`).join('\n');
const storyId = (url: string) => createHash('sha1').update(url).digest('hex').slice(0, 16);

async function writeScript(date: string, s: NewsSettings): Promise<{ segments: NewsSegment[]; extras: NewsExtras }> {
  const [{ news, science, failed }, wx, world] = await Promise.all([gatherFeeds(), weather(s, date), annasWorld(date)]);
  if (!news.length && !science.length) throw new Error('Couldn’t reach any news sources. Check the internet connection and try again');
  setStage(date, 'writing');
  const words = Math.round(s.minutes * s.rate * 0.95);
  const day = new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const user = [
    `Today is ${day}. Aim for about ${words} words in total (roughly ${s.minutes} minutes read aloud): about 3 to 5 headline stories and 2 to 4 science stories, scaled to the length.`,
    `## Weather\n${wx ?? 'Unavailable: skip the forecast gracefully.'}`,
    world,
    tastes(),
    `## NEWS\n${list(news)}`,
    `## SCIENCE\n${list(science)}`,
    failed.length ? `(Unavailable this morning: ${failed.join(', ')}.)` : '',
  ].filter(Boolean).join('\n\n');

  const res = await claude().beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
    system: SYSTEM,
    messages: [{ role: 'user', content: user }],
  });
  if (res.stop_reason === 'refusal') throw new Error('Claude couldn’t write this morning’s script. Try again');
  if (res.stop_reason === 'max_tokens') throw new Error('The script came out too long. Try again');
  const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
  const raw = JSON.parse(text) as { segments: Array<{ id: NewsSegmentId; intro: string; stories: Array<{ ref: string; spoken: string }> }> };
  const byRef = new Map([...news, ...science].map((i) => [i.ref, i]));
  const votes = new Map((db.prepare('SELECT story_id, vote FROM news_vote').all() as Array<{ story_id: string; vote: number }>).map((v) => [v.story_id, v.vote]));
  // Keep the canonical order and drop any story whose ref isn't real.
  const segments = SEGMENTS.flatMap((meta) => {
    const seg = raw.segments.find((x) => x.id === meta.id);
    if (!seg) return [];
    const stories = seg.stories.flatMap((st) => {
      const item = byRef.get(st.ref.trim());
      if (!item || !st.spoken.trim()) return [];
      const id = storyId(item.url);
      return [{ id, headline: item.title, source: item.source, url: item.url, spoken: st.spoken.trim(), vote: (votes.get(id) ?? 0) as 1 | -1 | 0 }];
    });
    return [{ id: meta.id, title: meta.title, intro: seg.intro.trim(), stories }];
  });
  // Everything not read out, for the "Read more" section.
  const used = new Set(segments.flatMap((sg) => sg.stories.map((st) => st.id)));
  const extra = (items: FeedItem[]): NewsStory[] => items
    .map((it) => ({ id: storyId(it.url), headline: it.title, source: it.source, url: it.url, spoken: it.summary, vote: (votes.get(storyId(it.url)) ?? 0) as 1 | -1 | 0 }))
    .filter((st) => !used.has(st.id));
  const extras: NewsExtras = {
    uk: extra(news.filter((n) => !/World/.test(n.source))),
    world: extra(news.filter((n) => /World/.test(n.source))),
    science: extra(science),
  };
  return { segments, extras };
}

// ---------------------------------------------------------------- recording: voice pieces → music → m4a

/** Speakable text: strip anything `say` would treat as a command, links and markdown. */
const clean = (t: string) => t.replace(/\[\[|\]\]/g, ' ').replace(/https?:\/\/\S+/g, '').replace(/[*_#`]/g, '').replace(/\s+/g, ' ').trim();

/** Split long text at sentence ends into pieces the voice model handles well. */
function sentences(text: string, max = 320): string[] {
  const parts = text.match(/[^.!?]+[.!?]+["”’)]*\s*|[^.!?]+$/g) ?? [text];
  const out: string[] = [];
  let cur = '';
  for (const p of parts) {
    if (cur && (cur + p).length > max) { out.push(cur.trim()); cur = ''; }
    cur += p;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

interface Line { text: string; gapAfter: number }
function scriptLines(segs: NewsSegment[]): Line[] {
  const lines: Line[] = [];
  segs.forEach((s, si) => {
    const blocks = [clean(s.intro), ...s.stories.map((st) => clean(st.spoken))].filter(Boolean);
    blocks.forEach((block, bi) => {
      const pieces = sentences(block);
      pieces.forEach((text, pi) => {
        const lastInBlock = pi === pieces.length - 1;
        const lastInSeg = lastInBlock && bi === blocks.length - 1;
        // Short breath between sentences, a beat between stories, and room for the music between segments.
        lines.push({ text, gapAfter: lastInSeg ? (si === segs.length - 1 ? 0 : 1.6) : lastInBlock ? 0.6 : 0.25 });
      });
    });
  });
  return lines;
}

const SR = 44100;

async function speakLines(lines: Line[], s: NewsSettings, engine: NewsEngine, workDir: string, onProgress: (done: number, of: number) => void): Promise<VoicePiece[]> {
  let files: string[];
  if (engine === 'anna') {
    files = await cloneSpeak(lines.map((l) => l.text), workDir, onProgress);
  } else {
    const voice = await resolveVoice(s.voice);
    files = [];
    for (let i = 0; i < lines.length; i++) {
      const f = join(workDir, `${String(i).padStart(3, '0')}.wav`);
      writeFileSync(`${f}.txt`, lines[i].text);
      await run('/usr/bin/say', ['-v', voice, '-r', String(s.rate), '--file-format=WAVE', '--data-format=LEI16@24000', '-f', `${f}.txt`, '-o', f], { timeout: 5 * 60_000 });
      files.push(f);
      onProgress(i + 1, lines.length);
    }
  }
  return files.map((f, i) => ({ audio: trimSilence(toMono(readWav(f), SR), SR), gapAfter: lines[i].gapAfter }));
}

/** Record the lines and write the finished m4a; returns its length in seconds. */
async function record(lines: Line[], s: NewsSettings, engine: NewsEngine, file: string, seed: number, onProgress: (done: number, of: number) => void, onMixing?: () => void): Promise<number> {
  mkdirSync(AUDIO_DIR, { recursive: true });
  const work = join(AUDIO_DIR, `.work-${process.pid}-${Date.now()}`);
  mkdirSync(work, { recursive: true });
  try {
    const pieces = await speakLines(lines, s, engine, work, onProgress);
    onMixing?.();
    const intro = s.music ? 4.5 : 0.3;
    const voice = assembleVoice(pieces, SR, intro);
    const out = mix(voice, SR, { music: s.music, seed, intro, outro: s.music ? 7 : 0.5 });
    writeWav(join(work, 'mix.wav'), out);
    await run('/usr/bin/afconvert', ['-f', 'm4af', '-d', 'aac', '-b', s.music ? '128000' : '64000', join(work, 'mix.wav'), join(AUDIO_DIR, file)], { timeout: 5 * 60_000 });
    return out.ch[0].length / SR;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

/** Which voice reads: Anna's own if chosen and ready, else the Mac voice. */
const engineFor = (s: NewsSettings): NewsEngine => (s.engine === 'anna' && cloneReady() ? 'anna' : 'mac');

export async function previewVoice(p: { engine?: NewsEngine; voice?: string; rate?: number }): Promise<string> {
  if (!canSpeak()) throw new Error('Voices only work when the MiniAnnapolis server is on your Mac');
  const s = { ...getSettings(), music: true };
  const engine: NewsEngine = p.engine === 'anna' ? 'anna' : 'mac';
  if (engine === 'anna' && !cloneReady()) throw new Error(cloneInstalled() ? 'Record your voice in the voice booth first' : 'The voice engine isn’t installed on this Mac');
  if (engine === 'mac') {
    if (p.voice && !(await listVoices()).includes(p.voice)) throw new Error('That voice isn’t installed');
    if (p.voice) s.voice = p.voice;
    if (p.rate) s.rate = Math.max(130, Math.min(240, Math.round(p.rate)));
  }
  for (const f of existsSync(AUDIO_DIR) ? readdirSync(AUDIO_DIR) : []) if (f.startsWith('preview-')) try { unlinkSync(join(AUDIO_DIR, f)); } catch { /* gone */ }
  const file = `preview-${Math.random().toString(36).slice(2, 10).padEnd(8, '0')}.m4a`;
  const lines: Line[] = [
    { text: "Good morning, MiniAnnapolis! I'm Anchor Anna, and here's what's happening in your world today.", gapAfter: 0.6 },
    { text: 'Over in London, expect soft winter sunshine and a high of nine degrees.', gapAfter: 0 },
  ];
  await record(lines, s, engine, file, Date.now() % 100000, () => undefined);
  return `/api/news/audio/${file}`;
}

// ---------------------------------------------------------------- episodes

interface Row { date: string; status: NewsEpisode['status']; stage: NewsStage | null; progress: string | null; segments: string; extras: string; audio: string | null; duration: number | null; voice: string | null; error: string | null; attempts: number; created_at: string }
const toEpisode = (r: Row): NewsEpisode => ({
  date: r.date, status: r.status, stage: r.stage, progress: r.progress ? JSON.parse(r.progress) : null, segments: JSON.parse(r.segments) as NewsSegment[],
  extras: { uk: [], world: [], science: [], ...(JSON.parse(r.extras || '{}') as Partial<NewsExtras>) }, audio: r.audio ? `/api/news/audio/${r.audio}` : null,
  durationSec: r.duration, voice: r.voice, createdAt: r.created_at, error: r.error,
});
const getRow = (date: string) => db.prepare('SELECT * FROM news_episode WHERE date = ?').get(date) as Row | undefined;
export const getEpisode = (date: string) => { const r = getRow(date); return r ? toEpisode(r) : null; };
function setStage(date: string, stage: NewsStage) {
  db.prepare('UPDATE news_episode SET stage = ? WHERE date = ?').run(stage, date);
}

const running = new Set<string>();

/** Make (or remake) the broadcast for a date. Returns straight away; poll the episode for progress. */
export function generate(date = localDate()): NewsEpisode {
  if (running.has(date)) return getEpisode(date)!;
  if (!aiReady()) throw new Error('Claude is not connected yet, so Anchor Anna can’t write the script');
  if (!canSpeak()) throw new Error('The broadcast is recorded with your Mac’s voices, so the server needs to run on your Mac');
  running.add(date);
  const prev = getRow(date);
  db.prepare(
    `INSERT INTO news_episode (date, status, stage, attempts) VALUES (?, 'generating', 'gathering', 1)
     ON CONFLICT(date) DO UPDATE SET status = 'generating', stage = 'gathering', progress = NULL, error = NULL, attempts = attempts + 1`,
  ).run(date);
  (async () => {
    const s = getSettings();
    try {
      const { segments, extras } = await writeScript(date, s);
      db.prepare('UPDATE news_episode SET segments = ?, extras = ?, stage = ? WHERE date = ?').run(JSON.stringify(segments), JSON.stringify(extras), 'recording', date);
      const engine = engineFor(s);
      const voice = engine === 'anna' ? 'Anna' : await resolveVoice(s.voice);
      // A fresh file name each time, so phones don't play a cached older take.
      const file = `${date}-${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}.m4a`;
      const seed = Number(date.replace(/-/g, '')) + (prev?.attempts ?? 0);
      const duration = await record(scriptLines(segments), s, engine, file, seed,
        (done, of) => db.prepare('UPDATE news_episode SET progress = ? WHERE date = ?').run(JSON.stringify({ done, of }), date),
        () => setStage(date, 'mixing'));
      if (prev?.audio && AUDIO_FILE.test(prev.audio)) try { unlinkSync(join(AUDIO_DIR, prev.audio)); } catch { /* gone */ }
      db.prepare("UPDATE news_episode SET status = 'ready', stage = NULL, progress = NULL, audio = ?, duration = ?, voice = ?, created_at = datetime('now') WHERE date = ?").run(file, duration, voice, date);
      db.prepare("INSERT INTO notification (kind, building_id, text) VALUES ('bubble', 'news-studio', ?)").run('Your morning broadcast is ready 📺');
    } catch (e) {
      const { aiErrorMessage } = await import('./ai.ts');
      db.prepare("UPDATE news_episode SET status = 'failed', stage = NULL, progress = NULL, error = ? WHERE date = ?").run(aiErrorMessage(e).slice(0, 500), date);
      console.warn('[news] failed:', e);
    } finally {
      running.delete(date);
    }
  })();
  return getEpisode(date)!;
}

export function vote(storyId: string, v: number) {
  const val = v > 0 ? 1 : v < 0 ? -1 : 0;
  // Find the story in recent episodes so the vote keeps its source and headline.
  const rows = db.prepare('SELECT segments, extras FROM news_episode ORDER BY date DESC LIMIT 14').all() as Array<{ segments: string; extras: string }>;
  let found: { source: string; headline: string } | null = null;
  for (const r of rows) {
    const ex = JSON.parse(r.extras || '{}') as Partial<NewsExtras>;
    const all = [...(JSON.parse(r.segments) as NewsSegment[]).flatMap((sg) => sg.stories), ...(ex.uk ?? []), ...(ex.world ?? []), ...(ex.science ?? [])];
    found ??= all.find((x) => x.id === storyId) ?? null;
  }
  if (!found) throw new Error('That story has gone');
  if (val === 0) db.prepare('DELETE FROM news_vote WHERE story_id = ?').run(storyId);
  else db.prepare('INSERT INTO news_vote (story_id, source, headline, vote) VALUES (?, ?, ?, ?) ON CONFLICT(story_id) DO UPDATE SET vote = excluded.vote, at = datetime(\'now\')').run(storyId, found.source, found.headline, val);
  // Write the vote into every stored copy of the story.
  for (const r of db.prepare('SELECT date, segments, extras FROM news_episode ORDER BY date DESC LIMIT 14').all() as Array<{ date: string; segments: string; extras: string }>) {
    const segs = JSON.parse(r.segments) as NewsSegment[];
    const ex = { uk: [], world: [], science: [], ...(JSON.parse(r.extras || '{}') as Partial<NewsExtras>) } as NewsExtras;
    let changed = false;
    for (const st of [...segs.flatMap((sg) => sg.stories), ...ex.uk, ...ex.world, ...ex.science]) if (st.id === storyId) { st.vote = val as 1 | -1 | 0; changed = true; }
    if (changed) db.prepare('UPDATE news_episode SET segments = ?, extras = ? WHERE date = ?').run(JSON.stringify(segs), JSON.stringify(ex), r.date);
  }
}

export function audioPath(file: string) {
  if (!AUDIO_FILE.test(file)) return null;
  const p = join(AUDIO_DIR, file);
  return existsSync(p) ? p : null;
}

export async function newsState(): Promise<NewsState> {
  const today = localDate();
  return {
    today: getEpisode(today),
    recent: (db.prepare("SELECT date, duration, status FROM news_episode WHERE date < ? AND status = 'ready' ORDER BY date DESC LIMIT 7").all(today) as Array<{ date: string; duration: number | null; status: NewsEpisode['status'] }>)
      .map((r) => ({ date: r.date, durationSec: r.duration, status: r.status })),
    settings: await settingsForUi(),
    voices: await listVoices(),
    aiReady: aiReady(),
    canSpeak: canSpeak(),
    ownVoice: { installed: cloneInstalled(), sample: getVoiceProfile() },
  };
}

/** Each minute: if it's past the broadcast time and today's episode isn't made yet, make it. */
export function startNewsSchedule() {
  // Anything left half-made by a restart counts as failed (and can be retried).
  db.prepare("UPDATE news_episode SET status = 'failed', stage = NULL, progress = NULL, error = 'The server restarted while this was being made' WHERE status = 'generating'").run();
  const tick = () => {
    const s = getSettings();
    if (!s.auto || !aiReady() || !canSpeak()) return;
    const now = new Date();
    const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    // Only in the morning window, so a laptop opened at night doesn't make "this morning's" news.
    if (hm < s.time || now.getHours() >= 12) return;
    const r = getRow(localDate());
    if (!r || (r.status === 'failed' && r.attempts < 3)) {
      try { generate(); } catch (e) { console.warn('[news] schedule:', e); }
    }
  };
  setInterval(tick, 60_000);
  setTimeout(tick, 5_000);
}
