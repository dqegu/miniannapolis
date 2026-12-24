import { useCallback, useEffect, useRef, useState } from 'react';
import type { NewsEpisode, NewsSettings, NewsState, NewsStory } from '@ma/shared';
import * as api from './api';
import { useRadio } from './Radio';
import { VoiceBooth } from './VoiceBooth';

const long = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
const short = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const dur = (s: number | null) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '');
const STAGES = { gathering: 'Gathering the headlines and your day…', writing: 'Anchor Anna is writing the script…', recording: 'Recording in the studio…', mixing: 'Mixing in the music…' } as const;
const ORDER = ['gathering', 'writing', 'recording', 'mixing'] as const;

function Anchor({ children }: { children: React.ReactNode }) {
  return (
    <div className="speech th-talk">
      <div className="speech-avatar" aria-hidden>👩🏾‍💼</div>
      <div>
        <div className="speech-name">Anchor Anna</div>
        <div className="speech-text">{children}</div>
      </div>
    </div>
  );
}

export function NewsStudio() {
  const [state, setState] = useState<NewsState | null>(null);
  const [episode, setEpisode] = useState<NewsEpisode | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const radio = useRadio();

  const reload = useCallback(async () => {
    try {
      setError(null);
      const s = await api.getNews();
      setState(s);
      setEpisode((cur) => (cur && cur.date !== s.today?.date ? cur : s.today));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the MiniAnnapolis server');
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);

  // While a broadcast is being made, check on it every few seconds.
  const generating = state?.today?.status === 'generating';
  useEffect(() => {
    if (!generating) return;
    const t = setInterval(reload, 3000);
    return () => clearInterval(t);
  }, [generating, reload]);

  if (!state) return error ? <p className="ct-error">⚠ {error}. Is the server running?</p> : <p className="ct-muted">Warming up the studio lights…</p>;
  const today = state.today;
  const make = async () => {
    setBusy(true);
    try {
      await api.generateNews();
      await reload();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start the broadcast');
    }
    setBusy(false);
  };
  const viewing = episode ?? today;
  const vote = async (id: string, v: 1 | -1 | 0) => {
    await api.voteNews(id, v).catch(() => undefined);
    const set = (list: NewsStory[]) => list.map((st) => (st.id === id ? { ...st, vote: v } : st));
    setEpisode((e) => {
      const base = e ?? state.today;
      return base && { ...base, segments: base.segments.map((s) => ({ ...s, stories: set(s.stories) })), extras: { uk: set(base.extras.uk), world: set(base.extras.world), science: set(base.extras.science) } };
    });
  };
  const isToday = viewing?.date === today?.date;

  return (
    <div className="ct news">
      {!today || today.status === 'failed' ? (
        <>
          <Anchor>
            {today?.status === 'failed'
              ? 'We had technical difficulties in the studio this morning.'
              : state.settings.auto
                ? `This morning's broadcast isn't on air yet. It's made automatically from ${state.settings.time} while your Mac is awake, or I can go live right now.`
                : "No broadcast yet today. Shall we go live?"}
          </Anchor>
          {today?.error && <p className="ct-error">⚠ {today.error}</p>}
          {!state.aiReady && <p className="ct-warn">Claude isn't connected, so I can't write the script yet.</p>}
          {!state.canSpeak && <p className="ct-warn">The broadcast is recorded with your Mac's voices, so the server needs to be running on your Mac.</p>}
          <button className="ct-cta news-live-btn" disabled={busy || !state.aiReady || !state.canSpeak} onClick={make}>🔴 Go live: make today's broadcast</button>
          <p className="ct-muted"><small>Takes a minute or two. Each broadcast costs roughly 10p of Claude API credit.</small></p>
        </>
      ) : today.status === 'generating' ? (
        <div className="ct-card news-making">
          <div className="news-onair">ON AIR SOON</div>
          <div className="news-stages">
            {ORDER.filter((s) => s !== 'mixing' || state.settings.music).map((s, i) => {
              const at = ORDER.indexOf(today.stage ?? 'gathering');
              const label = s === 'recording' && state.settings.engine === 'anna' && state.ownVoice.sample ? 'Recording in your voice…' : STAGES[s];
              return (
                <div key={s} className={`news-stage ${i < at ? 'is-done' : i === at ? 'is-on' : ''}`}>
                  {i < at ? '✓' : i === at ? '●' : '○'} {label}
                  {s === 'recording' && i === at && today.progress && <span className="news-prog"> {Math.round((today.progress.done / today.progress.of) * 100)}%</span>}
                </div>
              );
            })}
          </div>
        </div>
      ) : null}

      {viewing && viewing.status === 'ready' && (
        <Episode
          key={`${viewing.date}${viewing.audio}`}
          episode={viewing}
          title={isToday ? "This morning's broadcast" : `Broadcast from ${short(viewing.date)}`}
          onPlay={() => { if (radio.playing) radio.toggle(); api.logActivity('broadcast', viewing.date); }}
          onVote={vote}
          onRemake={isToday ? make : undefined}
          busy={busy}
        />
      )}

      {state.recent.length > 0 && (
        <div className="ct-card">
          <div className="ct-card-title">🗞️ Earlier broadcasts</div>
          <div className="news-recent">
            {today?.status === 'ready' && !isToday && <button className="ct-chipbtn" onClick={() => setEpisode(today)}>Today</button>}
            {state.recent.map((r) => (
              <button key={r.date} className={`ct-chipbtn ${viewing?.date === r.date ? 'is-on' : ''}`} onClick={async () => setEpisode(await api.getNewsEpisode(r.date))}>
                {short(r.date)} <small>{dur(r.durationSec)}</small>
              </button>
            ))}
          </div>
        </div>
      )}

      <Settings state={state} onSaved={reload} />

      {viewing && viewing.status === 'ready' && <ReadMore episode={viewing} onVote={vote} />}
    </div>
  );
}

function Episode({ episode, title, onPlay, onVote, onRemake, busy }: { episode: NewsEpisode; title: string; onPlay: () => void; onVote: (id: string, v: 1 | -1 | 0) => void; onRemake?: () => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="ct-card news-player">
        <div className="news-player-top">
          <div className="news-logo">MA<span>NEWS</span></div>
          <div className="news-player-meta">
            <strong>{title}</strong>
            <span>{long(episode.date)} · {dur(episode.durationSec)}{episode.voice ? ` · read by ${episode.voice}` : ''}</span>
          </div>
        </div>
        {episode.audio && <audio className="news-audio" controls preload="metadata" src={api.apiUrl(episode.audio)} onPlay={onPlay} />}
        {onRemake && <button className="ct-link news-remake" disabled={busy} onClick={onRemake}>↻ Make a fresh take</button>}
      </div>

      <div className="ct-card">
        <button className="hq-setup-head" onClick={() => setOpen(!open)}>
          <span className="ct-card-title">📝 Running order</span>
          <span className="ct-muted"><small>{open ? 'Hide' : 'Show'}</small></span>
        </button>
        {open && (
          <ol className="news-order">
            {episode.segments.map((s) => (
              <li key={s.id} className={`news-seg news-seg-${s.id}`}>
                <div className="news-seg-title">{s.title}</div>
                {s.intro && <p className="news-seg-intro">{s.intro}</p>}
                {s.stories.map((st) => (
                  <div key={st.id} className="news-story">
                    <div className="news-story-body">
                      <a href={st.url ?? undefined} target="_blank" rel="noreferrer" className="news-story-head">{st.headline}</a>
                      <small className="news-story-src">{st.source}</small>
                      <p>{st.spoken}</p>
                    </div>
                    <Thumbs st={st} onVote={onVote} />
                  </div>
                ))}
              </li>
            ))}
          </ol>
        )}
      </div>
    </>
  );
}

function Thumbs({ st, onVote }: { st: NewsStory; onVote: (id: string, v: 1 | -1 | 0) => void }) {
  return (
    <div className="news-thumbs" aria-label="Did you want this story?">
      <button className={st.vote === 1 ? 'is-on' : ''} aria-label="More like this" title="More like this" onClick={() => onVote(st.id, st.vote === 1 ? 0 : 1)}>👍</button>
      <button className={st.vote === -1 ? 'is-on' : ''} aria-label="Less like this" title="Less like this" onClick={() => onVote(st.id, st.vote === -1 ? 0 : -1)}>👎</button>
    </div>
  );
}

function ReadMore({ episode, onVote }: { episode: NewsEpisode; onVote: (id: string, v: 1 | -1 | 0) => void }) {
  const tabs = ([['uk', '🇬🇧 UK'], ['world', '🌍 World'], ['science', '🧠 AI & neuro']] as const).filter(([k]) => episode.extras[k].length);
  const [tab, setTab] = useState<'uk' | 'world' | 'science'>(tabs[0]?.[0] ?? 'uk');
  if (!tabs.length) return null;
  const list = episode.extras[tab];
  return (
    <div className="ct-card news-more">
      <div className="ct-card-title">📰 Read more</div>
      <p className="ct-muted"><small>Everything else from this morning's sources that didn't make the broadcast.</small></p>
      <div className="news-seg-btns">
        {tabs.map(([k, label]) => <button key={k} className={`ct-chipbtn ${tab === k ? 'is-on' : ''}`} onClick={() => setTab(k)}>{label} <small>{episode.extras[k].length}</small></button>)}
      </div>
      <div className="news-more-list">
        {list.map((st) => (
          <div key={st.id} className="news-story">
            <div className="news-story-body">
              <a href={st.url ?? undefined} target="_blank" rel="noreferrer" className="news-story-head">{st.headline}</a>
              <small className="news-story-src">{st.source}</small>
              {st.spoken && <p>{st.spoken}</p>}
            </div>
            <Thumbs st={st} onVote={onVote} />
          </div>
        ))}
      </div>
    </div>
  );
}

function Settings({ state, onSaved }: { state: NewsState; onSaved: () => Promise<void> }) {
  const s = state.settings;
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(() => new URLSearchParams(location.search).get('tab') === 'settings');
  const [preview, setPreview] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [place, setPlace] = useState(s.place.name);
  const audio = useRef<HTMLAudioElement>(null);
  useEffect(() => setPlace(s.place.name), [s.place.name]);

  const save = async (p: Partial<NewsSettings> & { placeName?: string }) => {
    try {
      setErr(null);
      await api.saveNewsSettings(p);
      await onSaved();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save');
      setPlace(s.place.name);
    }
  };
  const listen = async (engine: 'anna' | 'mac') => {
    setPreviewing(true);
    try {
      setErr(null);
      const r = await api.previewNewsVoice(engine === 'anna' ? { engine } : { engine, voice: s.voice, rate: s.rate });
      setPreview(api.apiUrl(r.audio));
      setTimeout(() => audio.current?.play().catch(() => undefined), 50);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not play a preview');
    }
    setPreviewing(false);
  };
  const own = state.ownVoice;
  const reader = s.engine === 'anna' && own.sample ? 'Your voice' : s.voice;

  return (
    <div className="ct-card">
      <button className="hq-setup-head" onClick={() => setOpen(!open)}>
        <span className="ct-card-title">🎛️ Studio settings</span>
        <span className="ct-muted"><small>{s.auto ? `Daily at ${s.time}` : 'Manual'} · {s.minutes} min · {reader}{s.music ? ' · 🎵' : ''}</small></span>
      </button>
      {open && (
        <div className="news-settings">
          <label className="hq-switch">
            <input type="checkbox" checked={s.auto} onChange={(e) => save({ auto: e.target.checked })} />
            <span>Make it automatically every morning at</span>
            <input type="time" className="ct-input news-time" value={s.time} disabled={!s.auto} onChange={(e) => e.target.value && save({ time: e.target.value })} />
          </label>
          <p className="ct-muted"><small>Your Mac needs to be on and awake then (or opened before noon) for the broadcast to be made.</small></p>

          <div className="news-field">
            <span>Length</span>
            <div className="news-seg-btns">
              {[3, 5, 8, 10].map((m) => <button key={m} className={`ct-chipbtn ${s.minutes === m ? 'is-on' : ''}`} onClick={() => save({ minutes: m })}>{m} min</button>)}
            </div>
          </div>

          <div className="news-field">
            <span>Read by</span>
            <div className="news-seg-btns">
              <button className={`ct-chipbtn ${s.engine === 'anna' ? 'is-on' : ''}`} disabled={!own.installed} onClick={() => save({ engine: 'anna' })}>🎙️ My voice</button>
              <button className={`ct-chipbtn ${s.engine === 'mac' ? 'is-on' : ''}`} onClick={() => save({ engine: 'mac' })}>💻 A Mac voice</button>
            </div>
          </div>

          {s.engine === 'anna' ? (
            <div className="vb-wrap">
              {!own.sample && <p className="ct-warn">Record your voice below. Until then, broadcasts use {s.voice}.</p>}
              <VoiceBooth installed={own.installed} sample={own.sample} onChange={onSaved} onTest={() => listen('anna')} testing={previewing} />
            </div>
          ) : (
            <>
              <div className="news-field">
                <span>Voice</span>
                <select className="ct-input" value={s.voice} onChange={(e) => save({ voice: e.target.value })} disabled={!state.voices.length}>
                  {!state.voices.includes(s.voice) && <option value={s.voice}>{s.voice}</option>}
                  {state.voices.map((v) => <option key={v} value={v}>{v}</option>)}
                </select>
                <button className="ct-chipbtn" disabled={previewing || !state.canSpeak} onClick={() => listen('mac')}>{previewing ? '…' : '▶ Listen'}</button>
              </div>
              <div className="news-field">
                <span>Pace</span>
                <input type="range" min={140} max={220} step={5} defaultValue={s.rate} onMouseUp={(e) => save({ rate: Number(e.currentTarget.value) })} onTouchEnd={(e) => save({ rate: Number(e.currentTarget.value) })} onKeyUp={(e) => save({ rate: Number(e.currentTarget.value) })} />
                <small>{s.rate} wpm</small>
              </div>
            </>
          )}
          {preview && <audio ref={audio} src={preview} controls className="news-audio news-preview" />}

          <label className="hq-switch news-music">
            <input type="checkbox" checked={s.music} onChange={(e) => save({ music: e.target.checked })} />
            <span>🎵 Quiet background music (dreamy, futuristic, a new mix each day)</span>
          </label>

          <div className="news-field">
            <span>Weather for</span>
            <input className="ct-input" value={place} onChange={(e) => setPlace(e.target.value)} onBlur={() => place.trim() && place !== s.place.name && save({ placeName: place })} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} />
          </div>
          {err && <p className="ct-error">⚠ {err}</p>}
        </div>
      )}
    </div>
  );
}
