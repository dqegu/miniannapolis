import { existsSync, readdirSync, unlinkSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { LIFE_AREAS, type BedroomSettings, type BedroomState, type DayReview, type ReviewAnswer, type SleepStage, type SleepVisualisation } from '@ma/shared';
import { MODEL, aiErrorMessage, aiReady, claude, logUsage } from './ai.ts';
import { db, DB_PATH } from './db.ts';
import { canRunShortcuts, createMission, hqState, runShortcut } from './hq.ts';
import { canSpeak, getSettings as newsSettings, resolveVoice } from './news.ts';
import { localDate } from './plans.ts';
import { clean, renderSpeech, sentences, type Line } from './render.ts';
import { getDoc, getProfile, listGoals, setDoc } from './townhall.ts';
import { cloneInstalled, cloneReady } from './voice.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS day_review (
    date       TEXT PRIMARY KEY,
    rating     INTEGER,
    answers    TEXT NOT NULL DEFAULT '[]',
    journal    TEXT NOT NULL DEFAULT '',
    reflection TEXT,
    done_at    TEXT,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS sleep_visual (
    date       TEXT PRIMARY KEY,
    status     TEXT NOT NULL,
    stage      TEXT,
    progress   TEXT,
    theme      TEXT NOT NULL DEFAULT '',
    title      TEXT NOT NULL DEFAULT '',
    paragraphs TEXT NOT NULL DEFAULT '[]',
    audio      TEXT,
    duration   REAL,
    voice      TEXT,
    error      TEXT,
    attempts   INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS sleep_log (
    night     TEXT PRIMARY KEY,
    in_bed_at TEXT NOT NULL
  );
`);

const AUDIO_DIR = join(dirname(DB_PATH), 'sleep');
const AUDIO_FILE = /^\d{4}-\d{2}-\d{2}-[a-z0-9]{6}\.m4a$/;
const str = (v: unknown, max: number) => String(v ?? '').slice(0, max);
const isTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return localDate(d);
};

// ---------------------------------------------------------------- times

const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const toHm = (m: number) => { const x = ((m % 1440) + 1440) % 1440; return `${String(Math.floor(x / 60)).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
/** Minutes on a noon-to-noon clock, so an evening and the morning after compare in order. */
const night = (m: number) => (m - 720 + 1440) % 1440;
const nowMin = (d = new Date()) => d.getHours() * 60 + d.getMinutes();
/** The evening a moment belongs to: before noon counts as the night before. */
export const nightOf = (d = new Date()) => (d.getHours() < 12 ? addDays(localDate(d), -1) : localDate(d));

const DEFAULTS: BedroomSettings = {
  wake: '06:00', sleepHours: 8, windDownMinutes: 45, nudge: true, sleepFocus: false,
  onShortcut: 'MA Sleep On', offShortcut: 'MA Sleep Off', autoVisualise: false, minutes: 10, engine: 'anna', music: true,
};
export const getSettings = (): BedroomSettings => ({ ...DEFAULTS, ...getDoc<Partial<BedroomSettings>>('bedroom_settings', {}) });
export const times = (s: BedroomSettings) => {
  const bed = toMin(s.wake) - Math.round(s.sleepHours * 60);
  return { bedtime: toHm(bed), windDown: toHm(bed - s.windDownMinutes) };
};
const cleanName = (v: unknown, fallback: string) => str(v, 80).replace(/[\u0000-\u001f]/g, '').trim() || fallback;

export function saveSettings(p: Partial<BedroomSettings>): BedroomSettings {
  const c = getSettings();
  const num = (v: unknown, lo: number, hi: number, d: number) => { const n = Number(v); return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : d; };
  const next: BedroomSettings = {
    wake: isTime(p.wake) ? p.wake : c.wake,
    sleepHours: p.sleepHours === undefined ? c.sleepHours : Math.round(num(p.sleepHours, 5, 11, c.sleepHours) * 4) / 4,
    windDownMinutes: p.windDownMinutes === undefined ? c.windDownMinutes : Math.round(num(p.windDownMinutes, 10, 120, c.windDownMinutes)),
    nudge: p.nudge === undefined ? c.nudge : !!p.nudge,
    sleepFocus: p.sleepFocus === undefined ? c.sleepFocus : !!p.sleepFocus,
    onShortcut: cleanName(p.onShortcut ?? c.onShortcut, DEFAULTS.onShortcut),
    offShortcut: cleanName(p.offShortcut ?? c.offShortcut, DEFAULTS.offShortcut),
    autoVisualise: p.autoVisualise === undefined ? c.autoVisualise : !!p.autoVisualise,
    minutes: p.minutes === undefined ? c.minutes : [5, 10, 15, 20].includes(Number(p.minutes)) ? Number(p.minutes) : c.minutes,
    engine: p.engine === 'mac' || p.engine === 'anna' ? p.engine : c.engine,
    music: p.music === undefined ? c.music : !!p.music,
  };
  setDoc('bedroom_settings', next);
  return next;
}

// ---------------------------------------------------------------- day review

interface ReviewRow { date: string; rating: number | null; answers: string; journal: string; reflection: string | null; done_at: string | null }
const PROMPT_IDS: ReviewAnswer['id'][] = ['proud', 'change', 'tomorrow'];

export function getReview(date: string): DayReview {
  const r = db.prepare('SELECT * FROM day_review WHERE date = ?').get(date) as ReviewRow | undefined;
  return r
    ? { date, rating: r.rating, answers: JSON.parse(r.answers) as ReviewAnswer[], journal: r.journal, reflection: r.reflection, doneAt: r.done_at }
    : { date, rating: null, answers: [], journal: '', reflection: null, doneAt: null };
}

export function saveReview(date: string, p: { rating?: number | null; answers?: ReviewAnswer[]; journal?: string; done?: boolean }): DayReview {
  const cur = getReview(date);
  const rating = p.rating === undefined ? cur.rating : p.rating === null ? null : Math.max(1, Math.min(5, Math.round(Number(p.rating)))) || null;
  const answers = Array.isArray(p.answers)
    ? PROMPT_IDS.map((id) => ({ id, text: str(p.answers!.find((a) => a?.id === id)?.text, 2000) })).filter((a) => a.text.trim())
    : cur.answers;
  const journal = p.journal === undefined ? cur.journal : str(p.journal, 20000);
  let doneAt = cur.doneAt;
  if (p.done && !cur.doneAt) {
    doneAt = new Date().toISOString();
    // "Tomorrow's one thing" becomes tomorrow's first mission.
    const one = answers.find((a) => a.id === 'tomorrow')?.text.trim().split('\n')[0];
    if (one) {
      const m = createMission({ title: one.slice(0, 200), date: addDays(date, 1) });
      db.prepare('UPDATE mission SET position = -50 WHERE id = ?').run(m.id);
    }
  }
  db.prepare(
    `INSERT INTO day_review (date, rating, answers, journal, done_at, updated_at) VALUES (?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(date) DO UPDATE SET rating = excluded.rating, answers = excluded.answers, journal = excluded.journal, done_at = excluded.done_at, updated_at = excluded.updated_at`,
  ).run(date, rating, JSON.stringify(answers), journal, doneAt);
  return getReview(date);
}

/** Move one of the day's unfinished missions to tomorrow. */
export function moveToTomorrow(date: string, id: number) {
  const r = db.prepare('SELECT date, done FROM mission WHERE id = ?').get(id) as { date: string; done: number } | undefined;
  if (!r || r.date !== date || r.done) return;
  const to = addDays(date, 1);
  const { p } = db.prepare('SELECT MAX(position) AS p FROM mission WHERE date = ?').get(to) as { p: number | null };
  db.prepare('UPDATE mission SET date = ?, plan_index = NULL, position = ? WHERE id = ?').run(to, (p ?? -1) + 1, id);
}

const REFLECT_SYSTEM = `You are Dreamer Anna, the mini Anna who looks after the Bedroom in MiniAnnapolis, Anna's life app. Anna has written in her evening journal. Write back a short reflection (60 to 120 words): warm, perceptive and honest, like a wise best friend. Notice what she might not see herself, name one thing to feel proud of, and if something is weighing on her, offer one gentle reframe. End with a single calm sentence to carry into sleep. Plain text, no lists, no emoji, British spelling. Do not give medical advice; if she sounds in real distress, kindly suggest talking to someone she trusts.`;

export async function reflect(date: string): Promise<DayReview> {
  const r = getReview(date);
  if (!r.journal.trim()) throw new Error('Write something in the journal first');
  const hq = hqState(date);
  const ctx = [
    `Her day (${date}): rated ${r.rating ?? 'unrated'} out of 5.`,
    `Missions done: ${hq.missions.filter((m) => m.done).map((m) => m.title).join('; ') || 'none'}. Not done: ${hq.missions.filter((m) => !m.done).map((m) => m.title).join('; ') || 'none'}.`,
    ...r.answers.map((a) => `${a.id === 'proud' ? 'Proud of' : a.id === 'change' ? 'Would change' : 'Tomorrow'}: ${a.text}`),
    `## Journal\n${r.journal}`,
  ].join('\n');
  const res = await claude().beta.messages.create({
    model: MODEL,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low' },
    system: REFLECT_SYSTEM,
    messages: [{ role: 'user', content: ctx }],
  });
  logUsage('Journal reflection', res);
  if (res.stop_reason === 'refusal') throw new Error('Dreamer Anna couldn’t reflect on this one. Try again');
  const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('').trim();
  db.prepare('UPDATE day_review SET reflection = ? WHERE date = ?').run(text.slice(0, 3000), date);
  return getReview(date);
}

// ---------------------------------------------------------------- sleep log & streak

export function inBed(at = new Date()) {
  db.prepare('INSERT INTO sleep_log (night, in_bed_at) VALUES (?, ?) ON CONFLICT(night) DO UPDATE SET in_bed_at = excluded.in_bed_at').run(nightOf(at), at.toISOString());
}
export function undoInBed() {
  db.prepare('DELETE FROM sleep_log WHERE night = ?').run(nightOf());
}

function nightStatus(n: string, bedtime: string): 'on-time' | 'late' | 'none' {
  const r = db.prepare('SELECT in_bed_at FROM sleep_log WHERE night = ?').get(n) as { in_bed_at: string } | undefined;
  if (!r) return 'none';
  return night(nowMin(new Date(r.in_bed_at))) <= night(toMin(bedtime)) + 15 ? 'on-time' : 'late';
}

function streak(bedtime: string): number {
  let n = nightOf(), count = 0;
  // Tonight only counts once she's in bed; an unlogged tonight doesn't break the run.
  if (nightStatus(n, bedtime) === 'none') n = addDays(n, -1);
  while (count < 3650 && nightStatus(n, bedtime) === 'on-time') { count++; n = addDays(n, -1); }
  return count;
}

// ---------------------------------------------------------------- sleep visualisation

function themes(): string[] {
  const goals = listGoals().filter((g) => g.status === 'active').map((g) => g.title);
  const areas = getProfile().areas.filter((a) => a.vision.trim()).map((a) => `Dream life: ${LIFE_AREAS.find((x) => x.id === a.area)?.name ?? a.area}`);
  return [...goals, ...areas];
}

function themeContext(theme: string): string {
  const p = getProfile();
  const g = listGoals().find((x) => x.title === theme);
  const parts = [`Dream life in a sentence: ${p.summary || '(not written yet)'}`, p.themes.length ? `Themes: ${p.themes.join(', ')}` : ''];
  if (g) {
    parts.push(`Tonight's scene is about her goal: "${g.title}".`, g.why ? `Why it matters to her: ${g.why}` : '', g.scene ? `Her own scene of it already done: ${g.scene}` : '', g.identity ? `Who she is when it's real: ${g.identity}` : '');
    const area = p.areas.find((a) => a.area === g.area);
    if (area?.vision) parts.push(`Her vision for this part of life: ${area.vision}`);
  } else {
    const name = theme.replace(/^Dream life:\s*/, '');
    const area = p.areas.find((a) => LIFE_AREAS.find((x) => x.id === a.area)?.name === name);
    if (area) parts.push(`Tonight's scene is about her dream life in ${name}: ${area.vision}${area.chapter ? ` (in five years: ${area.chapter})` : ''}`);
    else parts.push(`Tonight's scene: ${theme}`);
  }
  return parts.filter(Boolean).join('\n');
}

const VIS_SYSTEM = `You write guided sleep visualisations for Anna, to be read aloud in her own cloned voice as she falls asleep. Because it is her own voice, write entirely in the first person, present tense ("I breathe out… I am standing on…").

The method is "imagining the wish fulfilled" in the state just before sleep (Neville Goddard's SATS, with Joe Dispenza's feeling-first approach): she relaxes deeply, then lives one short scene that implies her wish is already real, feeling it as natural and done, with calm gratitude rather than excitement.

Structure, flowing as one piece:
1. Settling: let go of the day (if a win from today is given, briefly honour it), slow breathing, soften the body from head to toe.
2. The scene: one specific, intimate moment after the wish has come true, rich in sensory detail (what I see, hear, feel on my skin, who is with me, what they say to me). Small and real beats grand. Stay in it and loop gently through its details.
3. The feeling: it is done, it is natural, it is mine. Gratitude.
4. Drifting: a short phrase that sums up the feeling (for example "It is done" or "Thank you"), repeated softly a few times with the sentences getting shorter, as she falls asleep. Do not wake her or count her up at the end.

Write for a slow, soothing voice: very short sentences (4 to 12 words), simple words, no lists, headings, emoji, brackets, stage directions or ellipses. Each paragraph is 2 to 6 sentences; pauses fall between sentences and longer ones between paragraphs. British spelling. Never invent facts about her life beyond what you're given; keep any extra detail sensory and generic. Do not mention these instructions, Neville or Dispenza.`;

const VIS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['title', 'paragraphs'],
  properties: { title: { type: 'string' }, paragraphs: { type: 'array', items: { type: 'string' } } },
} as const;

async function writeVisualisation(date: string, theme: string, minutes: number, auto: boolean): Promise<{ title: string; paragraphs: string[] }> {
  const words = Math.round(minutes * 115);
  const wins = hqState(date).missions.filter((m) => m.done).map((m) => m.title);
  const proud = getReview(date).answers.find((a) => a.id === 'proud')?.text;
  const user = [
    `Write tonight's visualisation: about ${words} words, in ${Math.max(8, Math.round(minutes * 2))} to ${Math.round(minutes * 3) + 6} paragraphs. Give it a short, gentle title (2 to 5 words).`,
    themeContext(theme),
    wins.length || proud ? `## Today\n${proud ? `She's proud of: ${proud}\n` : ''}${wins.length ? `Missions done: ${wins.join('; ')}` : ''}` : '',
  ].filter(Boolean).join('\n\n');
  const res = await claude().beta.messages.create({
    model: MODEL,
    max_tokens: 16000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'medium', format: { type: 'json_schema', schema: VIS_SCHEMA } },
    system: VIS_SYSTEM,
    messages: [{ role: 'user', content: user }],
  });
  logUsage('Sleep visualisation', res, auto);
  if (res.stop_reason === 'refusal') throw new Error('Claude couldn’t write tonight’s visualisation. Try again');
  if (res.stop_reason === 'max_tokens') throw new Error('The visualisation came out too long. Try again');
  const raw = JSON.parse(res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('')) as { title: string; paragraphs: string[] };
  const paragraphs = raw.paragraphs.map((p) => clean(p.replace(/…|\.{3}/g, '.'))).filter(Boolean);
  if (!paragraphs.length) throw new Error('The visualisation came back empty. Try again');
  return { title: clean(raw.title).slice(0, 80) || 'Tonight', paragraphs };
}

/** Slow pacing: a long breath after each sentence and a longer rest between paragraphs. */
function visLines(paragraphs: string[]): Line[] {
  const lines: Line[] = [];
  paragraphs.forEach((p, pi) => {
    const ss = sentences(p, 200);
    const late = pi / paragraphs.length > 0.75; // the drifting part slows right down
    ss.forEach((text, si) => lines.push({ text, gapAfter: si < ss.length - 1 ? (late ? 2.4 : 1.5) : pi === paragraphs.length - 1 ? 0 : late ? 6 : 4 }));
  });
  return lines;
}

interface VisRow { date: string; status: SleepVisualisation['status']; stage: SleepStage | null; progress: string | null; theme: string; title: string; paragraphs: string; audio: string | null; duration: number | null; voice: string | null; error: string | null; attempts: number; created_at: string }
const toVis = (r: VisRow): SleepVisualisation => ({
  date: r.date, status: r.status, stage: r.stage, progress: r.progress ? JSON.parse(r.progress) : null, theme: r.theme, title: r.title,
  paragraphs: JSON.parse(r.paragraphs) as string[], audio: r.audio ? `/api/bedroom/audio/${r.audio}` : null, durationSec: r.duration, voice: r.voice, createdAt: r.created_at, error: r.error,
});
const visRow = (date: string) => db.prepare('SELECT * FROM sleep_visual WHERE date = ?').get(date) as VisRow | undefined;
export const getVisualisation = (date: string) => { const r = visRow(date); return r ? toVis(r) : null; };
const running = new Set<string>();

/** Pick tonight's theme: the one asked for, or rotate through goals and dream-life areas night by night. */
function pickTheme(date: string, asked?: string): string {
  const all = themes();
  if (asked && all.includes(asked)) return asked;
  if (!all.length) return 'A calm, happy life that is already mine';
  return all[Math.floor(new Date(`${date}T12:00:00`).getTime() / 864e5) % all.length];
}

/** Make (or remake) the visualisation for a night. Returns straight away; poll for progress. */
export function generateVisualisation(date = nightOf(), theme?: string, auto = false): SleepVisualisation {
  if (running.has(date)) return getVisualisation(date)!;
  if (!aiReady()) throw new Error('Claude is not connected yet, so I can’t write tonight’s visualisation');
  if (!canSpeak()) throw new Error('The visualisation is recorded on your Mac, so the server needs to run on your Mac');
  running.add(date);
  const prev = visRow(date);
  // If only the recording failed last time, keep the words Claude already wrote: retrying costs nothing.
  const reuse = !!prev && prev.status === 'failed' && prev.paragraphs !== '[]' && !theme;
  const t = reuse ? prev!.theme : pickTheme(date, theme);
  db.prepare(
    `INSERT INTO sleep_visual (date, status, stage, theme, attempts) VALUES (?, 'generating', 'writing', ?, 1)
     ON CONFLICT(date) DO UPDATE SET status = 'generating', stage = 'writing', theme = excluded.theme, progress = NULL, error = NULL, attempts = attempts + 1`,
  ).run(date, t);
  (async () => {
    const s = getSettings();
    try {
      const { title, paragraphs } = reuse
        ? { title: prev!.title, paragraphs: JSON.parse(prev!.paragraphs) as string[] }
        : await writeVisualisation(date, t, s.minutes, auto);
      db.prepare("UPDATE sleep_visual SET title = ?, paragraphs = ?, stage = 'recording' WHERE date = ?").run(title, JSON.stringify(paragraphs), date);
      const engine = s.engine === 'anna' && cloneReady() ? 'anna' : 'mac';
      const ns = newsSettings();
      const macVoice = engine === 'mac' ? await resolveVoice(ns.voice) : '';
      const file = `${date}-${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}.m4a`;
      const duration = await renderSpeech({
        lines: visLines(paragraphs), engine, macVoice, rate: Math.max(130, ns.rate - 40), music: s.music, style: 'sleep',
        seed: Number(date.replace(/-/g, '')) + (prev?.attempts ?? 0), dir: AUDIO_DIR, file,
        onProgress: (done, of) => db.prepare('UPDATE sleep_visual SET progress = ? WHERE date = ?').run(JSON.stringify({ done, of }), date),
        onMixing: () => db.prepare("UPDATE sleep_visual SET stage = 'mixing' WHERE date = ?").run(date),
      });
      if (prev?.audio && AUDIO_FILE.test(prev.audio)) try { unlinkSync(join(AUDIO_DIR, prev.audio)); } catch { /* gone */ }
      db.prepare("UPDATE sleep_visual SET status = 'ready', stage = NULL, progress = NULL, audio = ?, duration = ?, voice = ?, created_at = datetime('now') WHERE date = ?")
        .run(file, duration, engine === 'anna' ? 'Anna' : macVoice, date);
      prune();
    } catch (e) {
      db.prepare("UPDATE sleep_visual SET status = 'failed', stage = NULL, progress = NULL, error = ? WHERE date = ?").run(aiErrorMessage(e).slice(0, 500), date);
      console.warn('[bedroom] visualisation failed:', e);
    } finally {
      running.delete(date);
    }
  })();
  return getVisualisation(date)!;
}

/** Keep the last 7 nights' audio; older nights keep their words. */
function prune() {
  const keep = new Set((db.prepare("SELECT audio FROM sleep_visual WHERE audio IS NOT NULL ORDER BY date DESC LIMIT 7").all() as Array<{ audio: string }>).map((r) => r.audio));
  db.prepare(`UPDATE sleep_visual SET audio = NULL WHERE audio IS NOT NULL AND audio NOT IN (${[...keep].map(() => '?').join(',') || "''"})`).run(...keep);
  for (const f of existsSync(AUDIO_DIR) ? readdirSync(AUDIO_DIR) : []) if (AUDIO_FILE.test(f) && !keep.has(f)) try { unlinkSync(join(AUDIO_DIR, f)); } catch { /* gone */ }
}

export function audioPath(file: string) {
  if (!AUDIO_FILE.test(file)) return null;
  const p = join(AUDIO_DIR, file);
  return existsSync(p) ? p : null;
}

// ---------------------------------------------------------------- state

export function bedroomState(): BedroomState {
  const s = getSettings();
  const { bedtime, windDown } = times(s);
  const date = nightOf();
  const hq = hqState(date);
  const now = night(nowMin());
  const inBedRow = db.prepare('SELECT in_bed_at FROM sleep_log WHERE night = ?').get(date) as { in_bed_at: string } | undefined;
  return {
    date,
    review: getReview(date),
    missions: hq.missions,
    focusMinutes: hq.todayFocusMinutes,
    visualisation: getVisualisation(date),
    recent: (db.prepare("SELECT date, title, duration FROM sleep_visual WHERE date < ? AND status = 'ready' AND audio IS NOT NULL ORDER BY date DESC LIMIT 6").all(date) as Array<{ date: string; title: string; duration: number | null }>)
      .map((r) => ({ date: r.date, title: r.title, durationSec: r.duration })),
    themes: themes(),
    settings: s,
    bedtime,
    windDown,
    windingDown: !inBedRow && now >= night(toMin(windDown)) && now < night(toMin(s.wake)),
    inBedAt: inBedRow?.in_bed_at ?? null,
    streak: streak(bedtime),
    week: Array.from({ length: 7 }, (_, i) => addDays(date, i - 6)).map((n) => ({ night: n, status: nightStatus(n, bedtime) })),
    aiReady: aiReady(),
    canSpeak: canSpeak(),
    canRunShortcuts: canRunShortcuts(),
    ownVoice: { installed: cloneInstalled(), ready: cloneReady() },
  };
}

export function testShortcut(which: 'on' | 'off') {
  const s = getSettings();
  return runShortcut(which === 'on' ? s.onShortcut : s.offShortcut);
}

// ---------------------------------------------------------------- the nightly schedule

interface Flags { windDown?: string; focusOn?: boolean }

/** Every minute: start wind-down (nudge, Sleep Focus, tonight's visualisation) and switch Focus off at wake. */
export function startBedroomSchedule() {
  db.prepare("UPDATE sleep_visual SET status = 'failed', stage = NULL, progress = NULL, error = 'The server restarted while this was being made' WHERE status = 'generating'").run();
  const tick = () => {
    const s = getSettings();
    const { bedtime, windDown } = times(s);
    const flags = getDoc<Flags>('bedroom_flags', {});
    const now = night(nowMin());
    const n = nightOf();
    // Wind-down: from its start until two hours after bedtime (so opening the laptop at 3am doesn't fire it).
    if (flags.windDown !== n && now >= night(toMin(windDown)) && now < Math.min(night(toMin(bedtime)) + 120, night(toMin(s.wake)))) {
      flags.windDown = n;
      if (s.nudge) {
        db.prepare("INSERT INTO notification (kind, building_id, text) VALUES ('plane', 'bedroom', ?)").run(`Wind-down time 🌙 Lights out at ${bedtime}. Your routine is in the 🔔`);
        db.prepare("INSERT INTO notification (kind, building_id, text) VALUES ('bubble', 'bedroom', ?)").run('Time to wind down 🌙');
      }
      if (s.sleepFocus && canRunShortcuts()) {
        flags.focusOn = true;
        runShortcut(s.onShortcut).catch((e) => console.warn('[bedroom] Sleep Focus on failed:', e.message));
      }
      const v = visRow(n);
      if (s.autoVisualise && aiReady() && canSpeak() && !v) {
        try { generateVisualisation(n, undefined, true); } catch (e) { console.warn('[bedroom] schedule:', e); }
      }
    }
    // Morning: switch the Focus back off once it's past wake-up time.
    if (flags.focusOn && now >= night(toMin(s.wake))) {
      flags.focusOn = false;
      if (canRunShortcuts()) runShortcut(s.offShortcut).catch((e) => console.warn('[bedroom] Sleep Focus off failed:', e.message));
    }
    setDoc('bedroom_flags', flags);
  };
  setInterval(tick, 60_000);
  setTimeout(tick, 6_000);
}
