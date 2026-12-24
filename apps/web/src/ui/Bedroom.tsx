import { useCallback, useEffect, useRef, useState } from 'react';
import type { BedroomSettings, BedroomState, ReviewAnswer, SleepVisualisation } from '@ma/shared';
import * as api from './api';
import { useRadio } from './Radio';

const short = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const dur = (s: number | null) => (s ? `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}` : '');
const hm = (iso: string) => new Date(iso).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
const minsUntil = (t: string) => {
  const now = new Date();
  const [h, m] = t.split(':').map(Number);
  let d = h * 60 + m - (now.getHours() * 60 + now.getMinutes());
  // Nearest occurrence: past bedtime reads as negative, not "tomorrow's".
  if (d > 720) d -= 1440;
  if (d <= -720) d += 1440;
  return d;
};
const PROMPTS: Array<{ id: ReviewAnswer['id']; q: string; hint: string }> = [
  { id: 'proud', q: 'What am I proud of today?', hint: 'Big or tiny. It all counts.' },
  { id: 'change', q: 'What would I do differently?', hint: 'Revise it: picture the better version, then let it go.' },
  { id: 'tomorrow', q: "Tomorrow's one most important thing", hint: "It becomes tomorrow's first mission when you finish." },
];
const STAGES = { writing: 'Writing tonight’s scene…', recording: 'Recording…', mixing: 'Mixing in the sleep music…' } as const;
const ORDER = ['writing', 'recording', 'mixing'] as const;

function NightAnna({ children }: { children: React.ReactNode }) {
  return (
    <div className="speech th-talk">
      <div className="speech-avatar" aria-hidden>🌙</div>
      <div>
        <div className="speech-name">Dreamer Anna</div>
        <div className="speech-text">{children}</div>
      </div>
    </div>
  );
}

function useAct(reload: () => Promise<void>) {
  const [err, setErr] = useState<string | null>(null);
  const act = useCallback(async (fn: () => Promise<unknown>) => {
    try {
      setErr(null);
      await fn();
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Something went wrong');
    }
  }, [reload]);
  return { err, act };
}

export function Bedroom() {
  const [state, setState] = useState<BedroomState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setError(null);
      setState(await api.getBedroom());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the MiniAnnapolis server');
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  const generating = state?.visualisation?.status === 'generating';
  useEffect(() => {
    if (!generating) return;
    const t = setInterval(reload, 3000);
    return () => clearInterval(t);
  }, [generating, reload]);

  if (!state) return error ? <p className="ct-error">⚠ {error}. Is the server running?</p> : <p className="ct-muted">Fluffing the pillows…</p>;
  const toBed = minsUntil(state.bedtime);
  const greeting = state.inBedAt
    ? 'Sweet dreams, Anna. Press play, close your eyes and let the scene carry you.'
    : state.windingDown
      ? `Wind-down time. Lights out at ${state.bedtime}${toBed > 0 ? `, in ${toBed} minutes` : ''}. Review the day, then get cosy.`
      : `Lights out tonight at ${state.bedtime} for your ${state.settings.wake} wake-up. Wind-down starts at ${state.windDown}.`;

  return (
    <div className="ct bed">
      <NightAnna>{greeting}</NightAnna>
      <Bedtime state={state} reload={reload} />
      <Review state={state} reload={reload} />
      <Visualisation state={state} reload={reload} />
      <Settings state={state} reload={reload} />
    </div>
  );
}

// ---------------------------------------------------------------- 🛏️ bedtime & streak

function Bedtime({ state, reload }: { state: BedroomState; reload: () => Promise<void> }) {
  const { err, act } = useAct(reload);
  return (
    <div className="ct-card bed-time">
      <div className="bed-time-row">
        <div className="bed-big"><small>Lights out</small><strong>{state.bedtime}</strong></div>
        <div className="bed-big"><small>Wake</small><strong>{state.settings.wake}</strong></div>
        <div className="bed-big"><small>Streak</small><strong>{state.streak}<span> 🔥</span></strong></div>
      </div>
      <div className="bed-week" aria-label="The last seven nights">
        {state.week.map((w) => (
          <div key={w.night} className={`bed-night is-${w.status}`} title={`${short(w.night)}: ${w.status === 'on-time' ? 'in bed on time' : w.status === 'late' ? 'late' : 'not logged'}`}>
            <span>{w.status === 'on-time' ? '🌙' : w.status === 'late' ? '🌘' : '·'}</span>
            <small>{new Date(`${w.night}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'narrow' })}</small>
          </div>
        ))}
      </div>
      {state.inBedAt ? (
        <p className="bed-inbed">In bed at {hm(state.inBedAt)} ✓ <button className="ct-link" onClick={() => act(async () => { await api.undoBed(); window.dispatchEvent(new Event('ma-bedroom')); })}>undo</button></p>
      ) : (
        <button className="ct-cta bed-cta" onClick={() => act(async () => { await api.goToBed(); window.dispatchEvent(new Event('ma-bedroom')); })}>🛏️ I'm in bed</button>
      )}
      {err && <p className="ct-error">⚠ {err}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- 📝 day review

type Recog = { start(): void; stop(): void; abort(): void; continuous: boolean; interimResults: boolean; lang: string; onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onerror: (() => void) | null; onend: (() => void) | null };
const SpeechRec = (window as unknown as { SpeechRecognition?: new () => Recog; webkitSpeechRecognition?: new () => Recog }).SpeechRecognition
  ?? (window as unknown as { webkitSpeechRecognition?: new () => Recog }).webkitSpeechRecognition;

/** A 🎙️ button that types what you say onto the end of a text box (where the browser offers dictation). */
function Dictate({ onText }: { onText: (t: string) => void }) {
  const [on, setOn] = useState(false);
  const rec = useRef<Recog | null>(null);
  useEffect(() => () => rec.current?.abort(), []);
  if (!SpeechRec) return null;
  const toggle = () => {
    if (on) { rec.current?.stop(); return; }
    const r = new SpeechRec();
    r.continuous = true;
    r.interimResults = false;
    r.lang = 'en-GB';
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) onText(e.results[i][0].transcript.trim());
    };
    r.onerror = () => setOn(false);
    r.onend = () => setOn(false);
    rec.current = r;
    r.start();
    setOn(true);
  };
  return <button type="button" className={`bed-mic ${on ? 'is-on' : ''}`} onClick={toggle} title={on ? 'Stop dictating' : 'Say it instead'} aria-label={on ? 'Stop dictating' : 'Dictate'}>{on ? '⏹' : '🎙️'}</button>;
}

function Review({ state, reload }: { state: BedroomState; reload: () => Promise<void> }) {
  const { err, act } = useAct(reload);
  const r = state.review;
  const [answers, setAnswers] = useState<Record<string, string>>(() => Object.fromEntries(r.answers.map((a) => [a.id, a.text])));
  const [journal, setJournal] = useState(r.journal);
  const [journalOpen, setJournalOpen] = useState(!!r.journal);
  const [reflecting, setReflecting] = useState(false);
  const done = state.missions.filter((m) => m.done);
  const open = state.missions.filter((m) => !m.done);
  const list = (a: Record<string, string>) => PROMPTS.map((p) => ({ id: p.id, text: a[p.id] ?? '' }));
  const saveAnswers = (a = answers) => api.saveDayReview(state.date, { answers: list(a) }).catch(() => undefined);
  const append = (id: string, t: string) => setAnswers((cur) => { const next = { ...cur, [id]: [cur[id], t].filter(Boolean).join(' ') }; saveAnswers(next); return next; });

  return (
    <div className="ct-card bed-review">
      <div className="ct-card-title">📝 Today's review {r.doneAt && <span className="bed-done-tag">done ✓</span>}</div>

      <div className="bed-wins">
        <strong>✨ Wins</strong>
        {done.length ? (
          <ul>{done.map((m) => <li key={m.id}>✓ {m.title}{m.focusMinutes ? <small> · {m.focusMinutes} min undercover</small> : null}</li>)}</ul>
        ) : <p className="ct-muted"><small>No missions ticked off today. Getting through the day counts too.</small></p>}
        {state.focusMinutes > 0 && <p className="ct-muted"><small>🕶️ {state.focusMinutes} minutes of focus today</small></p>}
      </div>

      {open.length > 0 && (
        <div className="bed-open">
          <strong>Still open</strong>
          {open.map((m) => (
            <div key={m.id} className="bed-open-row">
              <span>{m.title}</span>
              <button className="ct-chipbtn" onClick={() => act(() => api.moveToTomorrow(state.date, m.id))}>→ Tomorrow</button>
            </div>
          ))}
        </div>
      )}

      <div className="bed-rating">
        <strong>How was today?</strong>
        <div>
          {[1, 2, 3, 4, 5].map((n) => (
            <button key={n} className={r.rating && n <= r.rating ? 'is-on' : ''} aria-label={`${n} out of 5`} onClick={() => act(() => api.saveDayReview(state.date, { rating: r.rating === n ? null : n }))}>★</button>
          ))}
        </div>
      </div>

      {PROMPTS.map((p) => (
        <label key={p.id} className="bed-prompt">
          <span>{p.q}</span>
          <div className="bed-input">
            <textarea className="ct-input" rows={p.id === 'tomorrow' ? 1 : 2} placeholder={p.hint} value={answers[p.id] ?? ''}
              onChange={(e) => setAnswers({ ...answers, [p.id]: e.target.value })} onBlur={() => saveAnswers()} />
            <Dictate onText={(t) => append(p.id, t)} />
          </div>
        </label>
      ))}

      {!r.doneAt ? (
        <button className="ct-cta bed-cta" onClick={() => act(async () => { await saveAnswers(); await api.saveDayReview(state.date, { done: true }); })}>Finish today's review ✓</button>
      ) : (
        <p className="hq-ok">Reviewed{answers.tomorrow ? `, and “${answers.tomorrow.split('\n')[0]}” is tomorrow's first mission` : ''}. Let today go now. 💗</p>
      )}

      <div className="bed-journal">
        <button className="hq-setup-head" onClick={() => setJournalOpen(!journalOpen)}>
          <span className="ct-card-title">📓 Free journal <small className="ct-muted">optional</small></span>
          <span className="ct-muted"><small>{journalOpen ? 'Hide' : 'Open'}</small></span>
        </button>
        {journalOpen && (
          <>
            <div className="bed-input">
              <textarea className="ct-input bed-journal-box" rows={6} placeholder="Anything on your mind…" value={journal}
                onChange={(e) => setJournal(e.target.value)} onBlur={() => api.saveDayReview(state.date, { journal }).catch(() => undefined)} />
              <Dictate onText={(t) => setJournal((j) => { const next = [j, t].filter(Boolean).join(' '); api.saveDayReview(state.date, { journal: next }).catch(() => undefined); return next; })} />
            </div>
            <button className="ct-chipbtn" disabled={reflecting || !journal.trim() || !state.aiReady} onClick={async () => {
              setReflecting(true);
              await act(async () => { await api.saveDayReview(state.date, { journal }); await api.reflectOnDay(state.date); });
              setReflecting(false);
            }}>{reflecting ? 'Dreamer Anna is reading…' : '✨ Ask Dreamer Anna to reflect'}</button>
            {r.reflection && <div className="bed-reflection">{r.reflection}</div>}
          </>
        )}
      </div>
      {err && <p className="ct-error">⚠ {err}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- 🌌 sleep visualisation

function Visualisation({ state, reload }: { state: BedroomState; reload: () => Promise<void> }) {
  const { err, act } = useAct(reload);
  const radio = useRadio();
  const [theme, setTheme] = useState('');
  const [viewing, setViewing] = useState<SleepVisualisation | null>(null);
  const [words, setWords] = useState(false);
  const tonight = state.visualisation;
  const v = viewing ?? tonight;
  const make = () => act(() => api.makeVisualisation(theme || undefined));
  const voiceNote = state.settings.engine === 'anna' && !state.ownVoice.ready
    ? 'Your voice isn’t recorded yet, so a Mac voice will read it. Record yours in the News Studio → Studio settings.'
    : null;

  return (
    <div className="ct-card bed-vis">
      <div className="ct-card-title">🌌 Sleep visualisation</div>
      {tonight?.status === 'generating' ? (
        <div className="bed-making">
          {ORDER.filter((s) => s !== 'mixing' || state.settings.music).map((s, i) => {
            const at = ORDER.indexOf(tonight.stage ?? 'writing');
            return (
              <div key={s} className={`news-stage ${i < at ? 'is-done' : i === at ? 'is-on' : ''}`}>
                {i < at ? '✓' : i === at ? '●' : '○'} {s === 'recording' && state.settings.engine === 'anna' && state.ownVoice.ready ? 'Recording in your voice…' : STAGES[s]}
                {s === 'recording' && i === at && tonight.progress && <span className="news-prog"> {Math.round((tonight.progress.done / tonight.progress.of) * 100)}%</span>}
              </div>
            );
          })}
          <p className="ct-muted"><small>In your voice this takes about as long as it plays, so roughly {state.settings.minutes} minutes.</small></p>
        </div>
      ) : v && v.status === 'ready' ? (
        <div className="bed-player">
          <div className="bed-player-top">
            <div className="bed-moon" aria-hidden>☾</div>
            <div className="news-player-meta">
              <strong>{v.title}</strong>
              <span>{v.date === state.date ? 'Tonight' : short(v.date)} · {dur(v.durationSec)} · {v.theme}</span>
            </div>
          </div>
          {v.audio && <audio className="news-audio" key={v.audio} controls preload="metadata" src={api.apiUrl(v.audio)} onPlay={() => { if (radio.playing) radio.toggle(); api.logActivity('visualisation', v.date); }} />}
          <button className="ct-link bed-words-btn" onClick={() => setWords(!words)}>{words ? 'Hide the words' : 'Read the words'}</button>
          {words && <div className="bed-words">{v.paragraphs.map((p, i) => <p key={i}>{p}</p>)}</div>}
        </div>
      ) : (
        <p className="ct-muted"><small>
          {tonight?.status === 'failed' ? `⚠ ${tonight.error}` : state.settings.autoVisualise ? `Tonight's is made automatically at ${state.windDown}, while your Mac is awake. Or make it now.` : 'Make tonight’s whenever you’re ready.'}
        </small></p>
      )}

      {tonight?.status !== 'generating' && (
        <div className="bed-make">
          <label className="news-field">
            <span>Tonight's scene</span>
            <select className="ct-input" value={theme} onChange={(e) => setTheme(e.target.value)}>
              <option value="">✨ Surprise me (rotates nightly)</option>
              {state.themes.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </label>
          <button className="ct-chipbtn bed-make-btn" disabled={!state.aiReady || !state.canSpeak} onClick={make}>
            {tonight?.status === 'ready' ? '↻ Make a new one for tonight' : '🌙 Make tonight’s visualisation'}
          </button>
          <p className="ct-muted"><small>About 5p of Claude credit each.{state.themes.length === 0 ? ' Add goals with a scene in the Town Hall to make these personal.' : ''}</small></p>
          {voiceNote && <p className="ct-warn"><small>{voiceNote}</small></p>}
        </div>
      )}

      {(state.recent.length > 0 || viewing) && (
        <div className="news-recent bed-recent">
          {viewing && tonight?.status === 'ready' && <button className="ct-chipbtn" onClick={() => setViewing(null)}>Tonight</button>}
          {state.recent.map((r) => (
            <button key={r.date} className={`ct-chipbtn ${viewing?.date === r.date ? 'is-on' : ''}`} onClick={async () => setViewing(await api.getVisualisation(r.date))}>
              {short(r.date)} <small>{r.title}</small>
            </button>
          ))}
        </div>
      )}
      {err && <p className="ct-error">⚠ {err}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- ⚙️ settings & Sleep Focus

function Settings({ state, reload }: { state: BedroomState; reload: () => Promise<void> }) {
  const { err, act } = useAct(reload);
  const s = state.settings;
  const [open, setOpen] = useState(() => new URLSearchParams(location.search).get('tab') === 'settings');
  const [ok, setOk] = useState<string | null>(null);
  const save = (p: Partial<BedroomSettings>) => act(() => api.saveBedroomSettings(p));
  const test = (which: 'on' | 'off') => {
    setOk(null);
    act(async () => {
      await api.testSleepShortcut(which);
      setOk(which === 'on' ? 'Sleep On ran ✓ Check your Mac and phone' : 'Sleep Off ran ✓');
    });
  };

  return (
    <div className="ct-card">
      <button className="hq-setup-head" onClick={() => setOpen(!open)}>
        <span className="ct-card-title">⚙️ Bedtime settings</span>
        <span className="ct-muted"><small>Wake {s.wake} · {s.sleepHours}h{s.sleepFocus ? ' · Sleep Focus' : ''}</small></span>
      </button>
      {open && (
        <div className="news-settings">
          <div className="news-field">
            <span>Wake up at</span>
            <input type="time" className="ct-input news-time" value={s.wake} onChange={(e) => e.target.value && save({ wake: e.target.value })} />
          </div>
          <div className="news-field">
            <span>Sleep</span>
            <div className="news-seg-btns">
              {[7, 7.5, 8, 8.5, 9].map((h) => <button key={h} className={`ct-chipbtn ${s.sleepHours === h ? 'is-on' : ''}`} onClick={() => save({ sleepHours: h })}>{h}h</button>)}
            </div>
          </div>
          <div className="news-field">
            <span>Wind down</span>
            <div className="news-seg-btns">
              {[30, 45, 60, 90].map((m) => <button key={m} className={`ct-chipbtn ${s.windDownMinutes === m ? 'is-on' : ''}`} onClick={() => save({ windDownMinutes: m })}>{m} min before</button>)}
            </div>
          </div>
          <p className="ct-muted"><small>So: wind-down at <b>{state.windDown}</b>, lights out at <b>{state.bedtime}</b>.</small></p>
          <label className="hq-switch news-music">
            <input type="checkbox" checked={s.nudge} onChange={(e) => save({ nudge: e.target.checked })} />
            <span>🔔 Nudge me when wind-down starts</span>
          </label>

          <div className="news-field">
            <span>Visualisation length</span>
            <div className="news-seg-btns">
              {[5, 10, 15, 20].map((m) => <button key={m} className={`ct-chipbtn ${s.minutes === m ? 'is-on' : ''}`} onClick={() => save({ minutes: m })}>{m} min</button>)}
            </div>
          </div>
          <label className="hq-switch news-music">
            <input type="checkbox" checked={s.autoVisualise} onChange={(e) => save({ autoVisualise: e.target.checked })} />
            <span>🌙 Make tonight's automatically at wind-down</span>
          </label>
          <div className="news-field">
            <span>Read by</span>
            <div className="news-seg-btns">
              <button className={`ct-chipbtn ${s.engine === 'anna' ? 'is-on' : ''}`} disabled={!state.ownVoice.installed} onClick={() => save({ engine: 'anna' })}>🎙️ My voice</button>
              <button className={`ct-chipbtn ${s.engine === 'mac' ? 'is-on' : ''}`} onClick={() => save({ engine: 'mac' })}>💻 A Mac voice</button>
            </div>
          </div>
          <label className="hq-switch news-music">
            <input type="checkbox" checked={s.music} onChange={(e) => save({ music: e.target.checked })} />
            <span>🎵 Ambient sleep music that fades out after you drift off</span>
          </label>

          <div className="bed-focus">
            <label className="hq-switch news-music">
              <input type="checkbox" checked={s.sleepFocus} disabled={!state.canRunShortcuts} onChange={(e) => save({ sleepFocus: e.target.checked })} />
              <span>📱💻 Turn on Sleep Focus on my Mac &amp; iPhone at wind-down, off at wake-up</span>
            </label>
            {!state.canRunShortcuts ? (
              <p className="ct-muted"><small>This works when the MiniAnnapolis server runs on your Mac.</small></p>
            ) : (
              <>
                <ol className="hq-steps">
                  <li>On your <b>iPhone</b>: Settings → Focus → <b>Sleep</b>. Choose which people and apps may still reach you, and a calm Lock Screen. Make sure <b>Share Across Devices</b> is on.</li>
                  <li>On your <b>Mac</b>, open <b>Shortcuts</b>. Make a shortcut called <b>{s.onShortcut}</b> with one action: <i>Set Focus</i> → <i>Sleep</i> → <i>On</i> → <i>Until Turned Off</i>.</li>
                  <li>Make another called <b>{s.offShortcut}</b>: <i>Set Focus</i> → <i>Sleep</i> → <i>Off</i>.</li>
                  <li>Tick the box above and tap <b>Test</b>. Your Mac may ask whether the server can control Shortcuts the first time: allow it.</li>
                </ol>
                <div className="hq-names">
                  <label>Start <input className="ct-input" defaultValue={s.onShortcut} onBlur={(e) => e.target.value !== s.onShortcut && save({ onShortcut: e.target.value })} /></label>
                  <button className="ct-chipbtn" onClick={() => test('on')}>Test</button>
                  <label>End <input className="ct-input" defaultValue={s.offShortcut} onBlur={(e) => e.target.value !== s.offShortcut && save({ offShortcut: e.target.value })} /></label>
                  <button className="ct-chipbtn" onClick={() => test('off')}>Test</button>
                </div>
                <p className="ct-muted"><small>Your Mac needs to be awake at wind-down and wake-up for these to run.</small></p>
              </>
            )}
            {ok && <p className="hq-ok">{ok}</p>}
          </div>
          {err && <p className="ct-error">⚠ {err}</p>}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the HUD pill during wind-down

export function BedtimePill({ onOpen }: { onOpen: () => void }) {
  const [s, setS] = useState<Pick<BedroomState, 'windingDown' | 'bedtime'> | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    let alive = true;
    const load = () => api.getBedroom().then((b) => alive && setS({ windingDown: b.windingDown, bedtime: b.bedtime })).catch(() => undefined);
    load();
    const poll = setInterval(load, 120_000);
    const clock = setInterval(() => tick((n) => n + 1), 30_000);
    const onChange = () => load();
    window.addEventListener('ma-bedroom', onChange);
    return () => { alive = false; clearInterval(poll); clearInterval(clock); window.removeEventListener('ma-bedroom', onChange); };
  }, []);
  useEffect(() => {
    document.body.classList.toggle('is-winding-down', !!s?.windingDown);
    return () => document.body.classList.remove('is-winding-down');
  }, [s?.windingDown]);
  if (!s?.windingDown) return null;
  const m = minsUntil(s.bedtime);
  return (
    <button className="mission-pill bed-pill" onClick={onOpen} title="Open the Bedroom">
      🌙 Wind down · lights out {s.bedtime}{m > 0 ? ` · ${m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`}` : ''}
    </button>
  );
}
