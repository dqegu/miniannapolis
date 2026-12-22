import { useCallback, useEffect, useRef, useState } from 'react';
import { FOCUS_PRESETS, LIFE_AREAS, type CaptureItem, type FocusSession, type HQState } from '@ma/shared';
import * as api from './api';

// ---------------------------------------------------------------- shared mission-mode state

/** Tell every listener (HQ panel, the HUD pill) that the focus session changed. */
export const missionChanged = () => window.dispatchEvent(new Event('ma-mission'));

/** The running focus session, shared between the laptop and the phone through the server. */
export function useFocusSession() {
  const [session, setSession] = useState<FocusSession | null>(null);
  const [last, setLast] = useState<FocusSession | null>(null);
  const refresh = useCallback(async () => {
    try {
      const s = await api.getSession();
      setSession(s.session);
      setLast(s.lastSession);
    } catch {
      /* server offline */
    }
  }, []);
  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 15_000);
    window.addEventListener('ma-mission', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(t);
      window.removeEventListener('ma-mission', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);
  return { session, last, refresh };
}

/** Seconds left, ticking every second. */
export function useCountdown(endsAt: string | null | undefined) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!endsAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [endsAt]);
  return endsAt ? Math.max(0, Math.round((new Date(endsAt).getTime() - now) / 1000)) : 0;
}

const pad = (n: number) => String(n).padStart(2, '0');
export const clock = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}` : `${pad(Math.floor(s / 60))}:${pad(s % 60)}`);
const mins = (m: number) => (m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`);
const presetLabel = (m: number) => (m >= 60 ? (m % 60 ? `${m} min` : `${m / 60} hr${m > 60 ? 's' : ''}`) : `${m} min`);

/** A little three-note chime for "mission complete". */
export function chime() {
  try {
    const ctx = new AudioContext();
    [659, 880, 1175].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = f;
      const t = ctx.currentTime + i * 0.16;
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.18, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.5);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.55);
    });
    setTimeout(() => ctx.close(), 1500);
  } catch {
    /* no audio */
  }
}

function Agent({ children }: { children: React.ReactNode }) {
  return (
    <div className="speech th-talk">
      <div className="speech-avatar" aria-hidden>🕵🏾‍♀️</div>
      <div>
        <div className="speech-name">Agent Anna</div>
        <div className="speech-text">{children}</div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- panel

type Tab = 'missions' | 'undercover' | 'inbox';

export function HQ() {
  const [state, setState] = useState<HQState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(() => (new URLSearchParams(location.search).get('tab') as Tab) || 'missions');
  const [pick, setPick] = useState<number | null>(null);
  const reload = useCallback(async () => {
    try {
      setError(null);
      setState(await api.getHQ());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the MiniAnnapolis server');
    }
  }, []);
  useEffect(() => {
    reload();
    window.addEventListener('ma-mission', reload);
    return () => window.removeEventListener('ma-mission', reload);
  }, [reload]);

  if (error) return <p className="ct-error">⚠ {error}. Is the server running?</p>;
  if (!state) return <p className="ct-muted">Decrypting today's missions…</p>;
  const ctx = { state, reload };
  const undercover = (id: number | null) => {
    setPick(id);
    setTab('undercover');
  };

  return (
    <div className="ct hq">
      <div className="ct-tabs th-tabs" role="tablist">
        {([
          ['missions', '🎯', 'Missions'],
          ['undercover', '🕶️', state.session ? 'Undercover' : 'Go undercover'],
          ['inbox', '📥', `Inbox${state.inbox.length ? ` (${state.inbox.length})` : ''}`],
        ] as const).map(([id, e, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={`${tab === id ? 'is-on' : ''} ${id === 'undercover' && state.session ? 'hq-live' : ''}`} onClick={() => setTab(id)}>
            <span>{e}</span> {label}
          </button>
        ))}
      </div>
      {tab === 'missions' && <MissionsTab {...ctx} onUndercover={undercover} />}
      {tab === 'undercover' && <UndercoverTab {...ctx} pick={pick} setPick={setPick} />}
      {tab === 'inbox' && <InboxTab {...ctx} />}
    </div>
  );
}

type Ctx = { state: HQState; reload: () => Promise<void> };

function useAct(reload: () => Promise<void>) {
  const [err, setErr] = useState<string | null>(null);
  const act = useCallback(async (fn: () => Promise<unknown>) => {
    try {
      setErr(null);
      await fn();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Something went wrong');
    }
    await reload();
  }, [reload]);
  return { err, act };
}

const AREA_EMOJI = Object.fromEntries(LIFE_AREAS.map((a) => [a.id, a.emoji]));

// ---------------------------------------------------------------- 🎯 Missions

function MissionsTab({ state, reload, onUndercover }: Ctx & { onUndercover: (id: number | null) => void }) {
  const { err, act } = useAct(reload);
  const [title, setTitle] = useState('');
  const [goalId, setGoalId] = useState<number | ''>('');
  const goal = (id: number | null) => state.goals.find((g) => g.id === id);
  const done = state.missions.filter((m) => m.done).length;

  const move = (i: number, d: -1 | 1) => {
    const ids = state.missions.map((m) => m.id);
    const j = i + d;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    act(() => api.reorderMissions(ids));
  };
  const add = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    act(() => api.createMission({ title: title.trim(), goalId: goalId === '' ? null : goalId }));
    setTitle('');
  };

  return (
    <>
      <Agent>
        {state.missions.length === 0
          ? "No missions yet. Your Clock Tower priorities land here automatically, or add your own below."
          : done === state.missions.length
            ? 'Every mission complete. Outstanding work, agent. 💅'
            : `${state.missions.length - done} mission${state.missions.length - done === 1 ? '' : 's'} to go${state.todayFocusMinutes ? ` · ${mins(state.todayFocusMinutes)} undercover today` : ''}. Your top 3 are starred.`}
      </Agent>

      {state.leftover.length > 0 && (
        <div className="ct-card hq-leftover">
          <div className="ct-card-title">🧳 Left over from earlier</div>
          {state.leftover.map((m) => (
            <div key={m.id} className="hq-left-row">
              <span className="hq-left-title">{m.title}<small>{new Date(`${m.date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</small></span>
              <button className="ct-chipbtn" onClick={() => act(() => api.rolloverMission(m.id, 'today'))}>→ Today</button>
              <button className="ct-chipbtn" title={m.actionId ? 'It stays on this week’s sprint list' : 'Add it to this week’s sprint actions'} onClick={() => act(() => api.rolloverMission(m.id, 'sprint'))}>↩ Sprint</button>
              <button className="ct-del" aria-label="Drop it" title="Drop it" onClick={() => act(() => api.rolloverMission(m.id, 'drop'))}>✕</button>
            </div>
          ))}
        </div>
      )}

      <div className="ct-card">
        <div className="ct-card-title">🎯 Today's missions</div>
        {state.missions.length === 0 && <p className="ct-muted">Nothing yet. Add one below.</p>}
        <ul className="hq-list">
          {state.missions.map((m, i) => {
            const g = goal(m.goalId);
            const live = state.session?.missionId === m.id;
            return (
              <li key={m.id} className={`hq-mission ${i < 3 ? 'is-top' : ''} ${m.done ? 'is-done' : ''} ${live ? 'is-live' : ''}`}>
                {i < 3 && <span className="hq-star" aria-label="Top 3">★</span>}
                <label className={`ct-check ${m.done ? 'is-done' : ''}`}>
                  <input type="checkbox" checked={m.done} onChange={() => act(() => api.updateMission(m.id, { done: !m.done }))} />
                  <span className="ct-box" aria-hidden>{m.done ? '♥' : ''}</span>
                  <span className="ct-check-text">
                    <span className="hq-title">{m.title}</span>
                    <span className="hq-tags">
                      {m.planIndex !== null && <span className="hq-tag hq-tag-plan">🕰️ plan</span>}
                      {m.actionId !== null && <span className="hq-tag hq-tag-sprint">🏁 sprint</span>}
                      {g && <span className="hq-tag">{AREA_EMOJI[g.area]} {g.title}</span>}
                      {m.focusMinutes > 0 && <span className="hq-tag hq-tag-time">🕶️ {mins(m.focusMinutes)}</span>}
                    </span>
                  </span>
                </label>
                <div className="hq-row-btns">
                  {!m.done && (
                    <button className="hq-go" title="Go undercover on this" onClick={() => onUndercover(m.id)} disabled={live}>{live ? '🕶️ live' : '🕶️'}</button>
                  )}
                  <button className="hq-move" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>▲</button>
                  <button className="hq-move" aria-label="Move down" disabled={i === state.missions.length - 1} onClick={() => move(i, 1)}>▼</button>
                  <button className="ct-del" aria-label="Remove" onClick={() => act(() => api.deleteMission(m.id))}>✕</button>
                </div>
              </li>
            );
          })}
        </ul>
        <form className="hq-add" onSubmit={add}>
          <input className="ct-input" value={title} maxLength={200} placeholder="New mission…" onChange={(e) => setTitle(e.target.value)} />
          <select className="ct-input hq-goal" value={goalId} onChange={(e) => setGoalId(e.target.value ? Number(e.target.value) : '')} aria-label="Goal it moves forward">
            <option value="">No goal</option>
            {state.goals.map((g) => <option key={g.id} value={g.id}>{AREA_EMOJI[g.area]} {g.title}</option>)}
          </select>
          <button className="ct-btn" disabled={!title.trim()}>Add</button>
        </form>
        {err && <p className="ct-error">⚠ {err}</p>}
      </div>

      <div className="ct-card">
        <div className="ct-card-title">🏁 From this week's sprint</div>
        {state.sprintActions.length === 0 ? (
          <p className="ct-muted">No open sprint actions for this week. When your sprint is running, this week's actions show up here to pull into today.</p>
        ) : (
          state.sprintActions.map((a) => (
            <div key={a.id} className="hq-left-row">
              <span className="hq-left-title">{a.title}{goal(a.goalId) && <small>{AREA_EMOJI[goal(a.goalId)!.area]} {goal(a.goalId)!.title}</small>}</span>
              <button className="ct-chipbtn" onClick={() => act(() => api.createMission({ title: a.title, actionId: a.id }))}>+ Today</button>
            </div>
          ))
        )}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- 🕶️ Going undercover

function UndercoverTab({ state, reload, pick, setPick }: Ctx & { pick: number | null; setPick: (id: number | null) => void }) {
  const { err, act } = useAct(async () => {
    missionChanged();
    await reload();
  });
  const open = state.missions.filter((m) => !m.done);
  const [minutes, setMinutes] = useState<number>(25);
  const [custom, setCustom] = useState('');
  const [free, setFree] = useState('');
  const s = state.session;
  const left = useCountdown(s?.endsAt);
  const mission = s?.missionId ? state.missions.find((m) => m.id === s.missionId) : undefined;
  const chosen = pick !== null && open.some((m) => m.id === pick) ? pick : null;

  // The server ends the session on time; refresh when the clock hits zero.
  const fired = useRef<number | null>(null);
  useEffect(() => {
    if (s && left === 0 && fired.current !== s.id) {
      fired.current = s.id;
      setTimeout(() => {
        missionChanged();
        reload();
      }, 1200);
    }
  }, [s, left, reload]);

  if (s) {
    const total = s.minutes * 60;
    const frac = total ? 1 - left / total : 1;
    const R = 80, C = 2 * Math.PI * R;
    return (
      <>
        <div className="ct-card hq-live-card">
          <div className="hq-ring">
            <svg viewBox="0 0 200 200" aria-hidden>
              <circle cx="100" cy="100" r={R} className="hq-ring-bg" />
              <circle cx="100" cy="100" r={R} className="hq-ring-fg" strokeDasharray={C} strokeDashoffset={C * (1 - frac)} />
            </svg>
            <div className="hq-ring-text">
              <strong>{clock(left)}</strong>
              <span>of {presetLabel(s.minutes)}</span>
            </div>
          </div>
          <div className="hq-live-title">🕶️ Undercover on <strong>{s.title}</strong></div>
          <div className="ct-row hq-live-btns">
            {mission && (
              <button className="ct-btn" onClick={() => act(async () => { await api.stopSession(); await api.updateMission(mission.id, { done: true }); chime(); })}>
                ✅ Mission accomplished
              </button>
            )}
            <button className="ct-chipbtn" onClick={() => act(() => api.stopSession())}>Abort mission</button>
          </div>
          {state.settings.macFocus && <p className="ct-muted"><small>Your “{state.settings.onShortcut}” shortcut ran when this started, and “{state.settings.offShortcut}” runs when it ends.</small></p>}
        </div>
        {err && <p className="ct-error">⚠ {err}</p>}
      </>
    );
  }

  const start = () => {
    const m = custom ? Number(custom) : minutes;
    act(() => api.startSession({ missionId: chosen, minutes: m, title: chosen ? undefined : free.trim() || undefined }));
    setPick(null);
  };
  const customOk = !custom || (Number(custom) >= 1 && Number(custom) <= 480);

  return (
    <>
      <Agent>
        {state.lastSession?.completed && Date.now() - new Date(state.lastSession.endedAt!).getTime() < 15 * 60000
          ? `Mission complete: ${presetLabel(state.lastSession.minutes)} on “${state.lastSession.title}”. Ready for the next one?`
          : 'Choose your mission and how long you’re going dark. The whole city goes quiet until you’re back.'}
      </Agent>
      <div className="ct-card">
        <div className="ct-card-title">1 · The mission</div>
        <div className="hq-pick">
          {open.map((m) => (
            <button key={m.id} className={`hq-pick-btn ${chosen === m.id ? 'is-on' : ''}`} onClick={() => setPick(chosen === m.id ? null : m.id)}>
              {state.missions.indexOf(m) < 3 ? '★ ' : ''}{m.title}
            </button>
          ))}
        </div>
        {chosen === null && (
          <input className="ct-input hq-free" value={free} maxLength={200} placeholder={open.length ? '…or something else' : 'What are you working on?'} onChange={(e) => setFree(e.target.value)} />
        )}
      </div>
      <div className="ct-card">
        <div className="ct-card-title">2 · How long</div>
        <div className="hq-presets">
          {FOCUS_PRESETS.map((m) => (
            <button key={m} className={`hq-preset ${!custom && minutes === m ? 'is-on' : ''}`} onClick={() => { setMinutes(m); setCustom(''); }}>{presetLabel(m)}</button>
          ))}
          <label className={`hq-preset hq-custom ${custom ? 'is-on' : ''}`}>
            <input type="number" min={1} max={480} inputMode="numeric" placeholder="other" value={custom} onChange={(e) => setCustom(e.target.value)} aria-label="Custom minutes" /> min
          </label>
        </div>
        <button className="ct-cta hq-start" disabled={!customOk} onClick={start}>🕶️ Go undercover</button>
        {err && <p className="ct-error">⚠ {err}</p>}
      </div>
      <FocusSetup state={state} reload={reload} />
    </>
  );
}

function FocusSetup({ state, reload }: Ctx) {
  const { err, act } = useAct(reload);
  const [ok, setOk] = useState<string | null>(null);
  const [openHelp, setOpenHelp] = useState(!state.settings.macFocus);
  const s = state.settings;
  const test = (which: 'on' | 'off') => {
    setOk(null);
    act(async () => {
      await api.testShortcut(which);
      setOk(which === 'on' ? 'Mission On ran ✓ Check your Mac and phone' : 'Mission Off ran ✓');
    });
  };
  return (
    <div className="ct-card hq-setup">
      <button className="hq-setup-head" onClick={() => setOpenHelp(!openHelp)}>
        <span className="ct-card-title">📱💻 Mission mode on your Mac &amp; iPhone</span>
        <span className={`hq-toggle-pill ${s.macFocus ? 'is-on' : ''}`}>{s.macFocus ? 'On' : 'Off'}</span>
      </button>
      {!state.canRunShortcuts ? (
        <p className="ct-muted"><small>This works when the MiniAnnapolis server runs on your Mac.</small></p>
      ) : (
        <>
          <label className="hq-switch">
            <input type="checkbox" checked={s.macFocus} onChange={(e) => act(() => api.saveHQSettings({ macFocus: e.target.checked }))} />
            <span>Switch on a Focus when a mission starts, and off when it ends</span>
          </label>
          {openHelp && (
            <ol className="hq-steps">
              <li>On your <b>iPhone</b>: Settings → Focus → <b>+</b> → Custom, name it <b>Mission</b>. Under <i>Silence notifications from</i>, add Instagram, TikTok, Snapchat and so on. Under <i>Customise screens</i>, pick a home-screen page with no social apps.</li>
              <li>Still in Settings → Focus, make sure <b>Share Across Devices</b> is on, so your Mac and iPhone switch together.</li>
              <li>On your <b>Mac</b>, open the <b>Shortcuts</b> app. Make a new shortcut called <b>{s.onShortcut}</b> with one action: <i>Set Focus</i> → <i>Mission</i> → <i>On</i> → <i>Until Turned Off</i>.</li>
              <li>Make another called <b>{s.offShortcut}</b>: <i>Set Focus</i> → <i>Mission</i> → <i>Off</i>.</li>
              <li>Turn the switch above on and tap <b>Test</b>. The first time, your Mac may ask whether the server can control Shortcuts: allow it.</li>
              <li><i>Want a hard block?</i> Apps like Opal or one sec can block social apps outright whenever the Mission Focus is on.</li>
            </ol>
          )}
          <div className="hq-names">
            <label>Start <input className="ct-input" defaultValue={s.onShortcut} onBlur={(e) => e.target.value !== s.onShortcut && act(() => api.saveHQSettings({ onShortcut: e.target.value }))} /></label>
            <button className="ct-chipbtn" onClick={() => test('on')}>Test</button>
            <label>End <input className="ct-input" defaultValue={s.offShortcut} onBlur={(e) => e.target.value !== s.offShortcut && act(() => api.saveHQSettings({ offShortcut: e.target.value }))} /></label>
            <button className="ct-chipbtn" onClick={() => test('off')}>Test</button>
          </div>
          {ok && <p className="hq-ok">{ok}</p>}
          {err && <p className="ct-error">⚠ {err}</p>}
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 📥 Quick capture

type Recog = { start(): void; stop(): void; abort(): void; continuous: boolean; interimResults: boolean; lang: string; onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null; onerror: (() => void) | null };
const SpeechRec = (window as unknown as { SpeechRecognition?: new () => Recog; webkitSpeechRecognition?: new () => Recog }).SpeechRecognition
  ?? (window as unknown as { webkitSpeechRecognition?: new () => Recog }).webkitSpeechRecognition;

function InboxTab({ state, reload }: Ctx) {
  const { err, act } = useAct(reload);
  const [text, setText] = useState('');
  const [rec, setRec] = useState<{ started: number; transcript: string } | null>(null);
  const [now, setNow] = useState(Date.now());
  const media = useRef<{ mr: MediaRecorder; chunks: Blob[]; recog: Recog | null; finalText: string } | null>(null);
  const canRecord = typeof MediaRecorder !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;

  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [rec]);
  useEffect(() => () => {
    media.current?.recog?.abort();
    media.current?.mr.stream.getTracks().forEach((t) => t.stop());
  }, []);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    act(() => api.captureText(text));
    setText('');
  };

  const startRec = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'].find((t) => MediaRecorder.isTypeSupported(t));
      const mr = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
      const box = { mr, chunks: [] as Blob[], recog: null as Recog | null, finalText: '' };
      mr.ondataavailable = (e) => e.data.size && box.chunks.push(e.data);
      mr.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(box.chunks, { type: mr.mimeType || 'audio/webm' });
        const transcript = box.finalText.trim();
        act(() => api.captureVoice(blob, transcript));
      };
      // Live transcription where the browser offers it (Chrome, Safari); the audio is kept either way.
      if (SpeechRec) {
        const r = new SpeechRec();
        r.continuous = true;
        r.interimResults = true;
        r.lang = 'en-GB';
        r.onresult = (e) => {
          let interim = '';
          for (let i = e.resultIndex; i < e.results.length; i++) {
            const res = e.results[i];
            if (res.isFinal) box.finalText += `${res[0].transcript} `;
            else interim += res[0].transcript;
          }
          setRec((cur) => (cur ? { ...cur, transcript: `${box.finalText}${interim}` } : cur));
        };
        r.onerror = () => { /* keep the recording even if transcription fails */ };
        try { r.start(); box.recog = r; } catch { /* already running */ }
      }
      media.current = box;
      mr.start(1000);
      setRec({ started: Date.now(), transcript: '' });
    } catch {
      act(async () => { throw new Error('MiniAnnapolis needs microphone access to record a voice note'); });
    }
  };
  const stopRec = () => {
    const box = media.current;
    setRec(null);
    if (!box) return;
    box.recog?.stop();
    // Give speech recognition a moment to deliver its last words.
    setTimeout(() => box.mr.state !== 'inactive' && box.mr.stop(), SpeechRec ? 600 : 0);
    media.current = null;
  };

  return (
    <>
      <div className="ct-card">
        <div className="ct-card-title">📥 Quick capture</div>
        {rec ? (
          <div className="hq-recording">
            <span className="hq-dot" aria-hidden /> Recording {clock(Math.round((now - rec.started) / 1000))}
            <p className="hq-transcript">{rec.transcript || (SpeechRec ? 'Listening…' : 'Your voice note is being recorded.')}</p>
            <button className="ct-btn" onClick={stopRec}>■ Stop &amp; save</button>
          </div>
        ) : (
          <form className="hq-add" onSubmit={save}>
            <input className="ct-input" value={text} maxLength={2000} placeholder="A thought, a task, an idea…" onChange={(e) => setText(e.target.value)} autoFocus />
            <button className="ct-btn" disabled={!text.trim()}>Save</button>
            {canRecord && <button type="button" className="hq-mic" onClick={startRec} aria-label="Record a voice note" title="Record a voice note">🎙️</button>}
          </form>
        )}
        {err && <p className="ct-error">⚠ {err}</p>}
      </div>
      <div className="ct-card">
        <div className="ct-card-title">🗂️ To sort</div>
        {state.inbox.length === 0 ? <p className="ct-muted">Inbox zero. Very spy-like. 🕶️</p> : (
          <ul className="hq-inbox">
            {state.inbox.map((c) => <InboxItem key={c.id} c={c} act={act} />)}
          </ul>
        )}
      </div>
    </>
  );
}

function InboxItem({ c, act }: { c: CaptureItem; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [v, setV] = useState(c.text);
  useEffect(() => setV(c.text), [c.text]);
  return (
    <li className="hq-note">
      <div className="hq-note-body">
        <textarea className="ct-input th-area" rows={v.length > 60 ? 2 : 1} value={v} placeholder={c.audio ? 'Voice note: add a few words so you remember…' : ''} onChange={(e) => setV(e.target.value)} onBlur={() => v !== c.text && act(() => api.updateCapture(c.id, v))} />
        {c.audio && <audio controls preload="none" src={api.apiUrl(c.audio)} />}
        <small>{new Date(`${c.createdAt.replace(' ', 'T')}Z`).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</small>
      </div>
      <div className="hq-note-btns">
        <button className="ct-chipbtn" onClick={() => act(() => api.captureToMission(c.id))} disabled={!v.trim()} title={v.trim() ? 'Make it one of today’s missions' : 'Add a few words first'}>→ Mission</button>
        <button className="ct-del" aria-label="Done, delete it" title="Done, delete it" onClick={() => act(() => api.deleteCapture(c.id))}>✕</button>
      </div>
    </li>
  );
}

// ---------------------------------------------------------------- the HUD pill, visible everywhere while undercover

export function MissionPill({ onOpen }: { onOpen: () => void }) {
  const { session, last } = useFocusSession();
  const left = useCountdown(session?.endsAt);
  const [done, setDone] = useState<FocusSession | null>(null);
  const seen = useRef<number | null>(null);

  useEffect(() => {
    document.body.classList.toggle('is-undercover', !!session);
    if (session) seen.current = session.id;
    return () => document.body.classList.remove('is-undercover');
  }, [session]);
  // The session we were watching has just ended on time: celebrate.
  useEffect(() => {
    if (!session && last && last.id === seen.current && last.completed) {
      seen.current = null;
      setDone(last);
      chime();
      const t = setTimeout(() => setDone(null), 9000);
      return () => clearTimeout(t);
    }
  }, [session, last]);
  useEffect(() => {
    if (session && left === 0) {
      const t = setTimeout(missionChanged, 1500);
      return () => clearTimeout(t);
    }
  }, [session, left]);

  if (done) {
    return (
      <button className="mission-pill is-done" onClick={() => { setDone(null); onOpen(); }}>
        🎉 Mission complete · {presetLabel(done.minutes)} on <strong>{done.title}</strong>
      </button>
    );
  }
  if (!session) return null;
  return (
    <button className="mission-pill" onClick={onOpen} title="Open HQ">
      <span className="hq-dot" aria-hidden /> 🕶️ Undercover · <strong>{session.title}</strong> · {clock(left)}
    </button>
  );
}

