import { useCallback, useEffect, useRef, useState } from 'react';
import type { Exercise, ExerciseKind, GarminDay, GymState, OverloadHint, SetEntry, Workout, WorkoutExercise, WorkoutTemplate } from '@ma/shared';
import * as api from './api';

const short = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
const today = () => new Date().toLocaleDateString('en-CA');
const kg = (n: number | null) => (n === null ? '' : `${Math.round(n * 100) / 100}`);
const fmtSet = (kind: ExerciseKind, s: { reps: number | null; weight: number | null; seconds: number | null }) =>
  kind === 'time' ? `${s.seconds ?? 0} s` : kind === 'weight' && s.weight ? `${kg(s.weight)}×${s.reps ?? 0}` : `${s.reps ?? 0}`;
const mins = (s: number | null) => (s ? `${Math.round(s / 60)} min` : '');
const km = (m: number | null) => (m && m > 50 ? `${(m / 1000).toFixed(1)} km` : '');
const hours = (s: number | null) => {
  if (!s) return '–';
  const m = Math.round(s / 60);
  return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
};
const EMOJI: Record<string, string> = { running: '🏃🏾‍♀️', strength_training: '🏋🏾‍♀️', cycling: '🚴🏾‍♀️', walking: '🚶🏾‍♀️', swimming: '🏊🏾‍♀️', yoga: '🧘🏾‍♀️', pilates: '🤸🏾‍♀️', hiking: '🥾', class: '💃🏾', other: '💪' };
const emoji = (t: string) => EMOJI[t] ?? (t.includes('run') ? '🏃🏾‍♀️' : t.includes('cycl') ? '🚴🏾‍♀️' : t.includes('swim') ? '🏊🏾‍♀️' : t.includes('yoga') ? '🧘🏾‍♀️' : '💪');
const QUICK_TYPES: Array<[string, string]> = [['class', 'Class'], ['pilates', 'Pilates'], ['yoga', 'Yoga'], ['running', 'Run'], ['walking', 'Walk'], ['cycling', 'Cycle'], ['swimming', 'Swim'], ['other', 'Other']];

function Coach({ children }: { children: React.ReactNode }) {
  return (
    <div className="speech th-talk">
      <div className="speech-avatar" aria-hidden>🏋🏾‍♀️</div>
      <div>
        <div className="speech-name">Coach Anna</div>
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

type Tab = 'train' | 'progress' | 'health' | 'settings';

export function Gym() {
  const [state, setState] = useState<GymState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('train');
  const reload = useCallback(async () => {
    try {
      setError(null);
      setState(await api.getGym());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the MiniAnnapolis server');
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  // Fresh Garmin data when you walk in (if it's been a while).
  const synced = useRef(false);
  useEffect(() => {
    const g = state?.garmin;
    if (!g || synced.current || !g.connected || g.syncing) return;
    synced.current = true;
    if (g.lastSync && Date.now() - new Date(g.lastSync).getTime() < 15 * 60_000) return;
    api.garminSync().then(() => { api.progressChanged(); return reload(); }).catch(() => reload());
  }, [state?.garmin, reload]);
  useEffect(() => {
    if (!state?.garmin.syncing) return;
    const t = setInterval(reload, 3000);
    return () => clearInterval(t);
  }, [state?.garmin.syncing, reload]);

  if (!state) return error ? <p className="ct-error">⚠ {error}. Is the server running?</p> : <p className="ct-muted">Racking the weights…</p>;
  const stale = state.overload.filter((h) => h.stale);
  const left = Math.max(0, state.settings.weeklyTarget - state.thisWeek);
  const greeting = state.active
    ? `${state.active.name} is on. Tick each set as you go and I'll do the maths.`
    : stale.length
      ? `${stale.length === 1 ? stale[0].name : `${stale.length} exercises`} ${stale.length === 1 ? 'has' : 'have'} been the same for ${state.settings.staleAfter}+ sessions. Time to go up: ${stale[0].suggestion.toLowerCase()}.`
      : left === 0
        ? `Weekly target hit 🔥 ${state.thisWeek} workouts this week. Anything else is a bonus.`
        : `${left} more workout${left === 1 ? '' : 's'} this week keeps your streak going. Consistency beats intensity.`;

  return (
    <div className="ct gym">
      <Coach>{greeting}</Coach>
      <div className="ct-tabs gym-tabs">
        {([['train', '🏋🏾‍♀️ Train'], ['progress', `📈 Progress${stale.length ? ` · ${stale.length}` : ''}`], ['health', '⌚ Garmin'], ['settings', '⚙️']] as Array<[Tab, string]>).map(([id, label]) => (
          <button key={id} className={tab === id ? 'is-on' : ''} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === 'train' && (
        <>
          <Week state={state} />
          {state.active ? <Active w={state.active} exercises={state.exercises} reload={reload} /> : <Start state={state} reload={reload} />}
          <History state={state} reload={reload} />
        </>
      )}
      {tab === 'progress' && <Progress state={state} reload={reload} />}
      {tab === 'health' && <Health state={state} reload={reload} />}
      {tab === 'settings' && <Settings state={state} reload={reload} />}
    </div>
  );
}

// ---------------------------------------------------------------- 🔥 this week

function Week({ state }: { state: GymState }) {
  const t = today();
  return (
    <div className="ct-card gym-week">
      <div className="gym-week-top">
        <div className="gym-big"><small>This week</small><strong>{state.thisWeek}<span>/{state.settings.weeklyTarget}</span></strong></div>
        <div className="gym-big"><small>Streak</small><strong>{state.streak}<span> wk 🔥</span></strong></div>
        <div className="gym-big"><small>All time</small><strong>{state.totals.workouts}<span> · {state.totals.prs} 🏆</span></strong></div>
      </div>
      <div className="gym-days">
        {state.week.map((d) => (
          <div key={d.date} className={`gym-day ${d.workouts.length ? 'is-on' : ''} ${d.date === t ? 'is-today' : ''}`} title={d.workouts.map((w) => w.name).join(', ') || short(d.date)}>
            <span>{d.workouts.length ? d.workouts.slice(0, 2).map((w) => emoji(w.type)).join('') : '·'}</span>
            <small>{new Date(`${d.date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'narrow' })}</small>
          </div>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- ▶️ start a workout

function Start({ state, reload }: { state: GymState; reload: () => Promise<void> }) {
  const { err, act } = useAct(reload);
  const [editing, setEditing] = useState<WorkoutTemplate | 'new' | null>(null);
  const [quick, setQuick] = useState(false);
  if (editing) return <TemplateEditor t={editing === 'new' ? null : editing} exercises={state.exercises} reload={reload} onDone={() => setEditing(null)} />;
  return (
    <div className="ct-card">
      <div className="ct-card-title">Start a workout</div>
      {state.templates.length === 0 && <p className="ct-muted">Save the workouts you repeat (like Lower A or Upper B) and I'll fill in last time's numbers for you.</p>}
      <div className="gym-templates">
        {state.templates.map((t) => (
          <div key={t.id} className="gym-template">
            <div className="gym-template-body">
              <strong>{t.name}</strong>
              <small>{t.exercises.map((e) => e.name).join(' · ') || 'No exercises yet'}</small>
            </div>
            <button className="ct-link" onClick={() => setEditing(t)} aria-label={`Edit ${t.name}`}>✎</button>
            <button className="ct-btn" onClick={() => act(() => api.startWorkout({ templateId: t.id }))}>Start</button>
          </div>
        ))}
      </div>
      <div className="gym-start-row">
        <button className="ct-chipbtn" onClick={() => setEditing('new')}>＋ Saved workout</button>
        <button className="ct-chipbtn" onClick={() => act(() => api.startWorkout({ name: 'Workout' }))}>Empty workout</button>
        <button className={`ct-chipbtn ${quick ? 'is-on' : ''}`} onClick={() => setQuick(!quick)}>Log a class, run…</button>
      </div>
      {quick && <QuickLog reload={reload} onDone={() => setQuick(false)} />}
      {err && <p className="ct-error">⚠ {err}</p>}
    </div>
  );
}

function QuickLog({ reload, onDone }: { reload: () => Promise<void>; onDone: () => void }) {
  const { err, act } = useAct(reload);
  const [name, setName] = useState('');
  const [type, setType] = useState('class');
  const [minutes, setMinutes] = useState('45');
  const [date, setDate] = useState(today());
  return (
    <form className="gym-quick" onSubmit={(e) => { e.preventDefault(); act(async () => { await api.logQuickWorkout({ name: name || QUICK_TYPES.find((q) => q[0] === type)![1], type, minutes: Number(minutes) || undefined, date }); api.progressChanged(); onDone(); }); }}>
      <input className="ct-input" placeholder="What did you do? (e.g. Reformer Pilates)" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="ct-row">
        <select className="ct-input" value={type} onChange={(e) => setType(e.target.value)}>{QUICK_TYPES.map(([v, l]) => <option key={v} value={v}>{EMOJI[v]} {l}</option>)}</select>
        <input className="ct-input gym-num" type="number" min={1} max={600} value={minutes} onChange={(e) => setMinutes(e.target.value)} aria-label="Minutes" /> min
        <input className="ct-input" type="date" max={today()} value={date} onChange={(e) => setDate(e.target.value)} />
        <button className="ct-btn">Log it</button>
      </div>
      {err && <p className="ct-error">⚠ {err}</p>}
    </form>
  );
}

function TemplateEditor({ t, exercises, reload, onDone }: { t: WorkoutTemplate | null; exercises: Exercise[]; reload: () => Promise<void>; onDone: () => void }) {
  const { err, act } = useAct(reload);
  const [name, setName] = useState(t?.name ?? '');
  const [rows, setRows] = useState(t?.exercises.map((e) => ({ exerciseId: e.exerciseId, sets: e.sets, reps: e.reps })) ?? []);
  const [pick, setPick] = useState('');
  const byId = new Map(exercises.map((e) => [e.id, e]));
  const add = async () => {
    const n = pick.trim();
    if (!n) return;
    const found = exercises.find((e) => e.name.toLowerCase() === n.toLowerCase()) ?? (await api.createExercise(n, 'weight'));
    if (!byId.has(found.id)) await reload();
    setRows((r) => [...r, { exerciseId: found.id, sets: 3, reps: found.kind === 'time' ? 1 : 10 }]);
    setPick('');
  };
  const move = (i: number, d: number) => setRows((r) => { const c = [...r]; const j = i + d; if (j < 0 || j >= c.length) return c; [c[i], c[j]] = [c[j], c[i]]; return c; });
  return (
    <div className="ct-card">
      <div className="ct-card-title">{t ? 'Edit saved workout' : 'New saved workout'}</div>
      <input className="ct-input gym-wide" placeholder="Name, e.g. Lower A" value={name} onChange={(e) => setName(e.target.value)} />
      <ul className="gym-trows">
        {rows.map((r, i) => {
          const e = byId.get(r.exerciseId);
          return (
            <li key={`${r.exerciseId}-${i}`}>
              <span className="gym-trow-name">{e?.name ?? 'Exercise'}</span>
              <input className="ct-input gym-num" type="number" min={1} max={10} value={r.sets} onChange={(ev) => setRows((x) => x.map((y, k) => (k === i ? { ...y, sets: Number(ev.target.value) || 1 } : y)))} aria-label="Sets" />
              {e?.kind !== 'time' && <>×<input className="ct-input gym-num" type="number" min={1} max={100} value={r.reps} onChange={(ev) => setRows((x) => x.map((y, k) => (k === i ? { ...y, reps: Number(ev.target.value) || 1 } : y)))} aria-label="Reps" /></>}
              <button className="routine-mini" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
              <button className="routine-mini" disabled={i === rows.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
              <button className="routine-mini" onClick={() => setRows((x) => x.filter((_, k) => k !== i))} aria-label="Remove">✕</button>
            </li>
          );
        })}
      </ul>
      <form className="routine-add" onSubmit={(e) => { e.preventDefault(); act(add); }}>
        <input className="ct-input" list="gym-exercises" placeholder="Add an exercise" value={pick} onChange={(e) => setPick(e.target.value)} />
        <button className="ct-btn">Add</button>
      </form>
      <ExerciseList exercises={exercises} />
      <div className="gym-start-row">
        <button className="ct-btn" onClick={() => act(async () => { await api.saveTemplate(t?.id ?? null, { name, exercises: rows }); onDone(); })}>Save</button>
        <button className="ct-link" onClick={onDone}>Cancel</button>
        {t && <button className="ct-link gym-danger" onClick={() => confirm(`Delete ${t.name}? Your logged workouts stay.`) && act(async () => { await api.deleteTemplate(t.id); onDone(); })}>Delete</button>}
      </div>
      {err && <p className="ct-error">⚠ {err}</p>}
    </div>
  );
}

const ExerciseList = ({ exercises }: { exercises: Exercise[] }) => (
  <datalist id="gym-exercises">{exercises.map((e) => <option key={e.id} value={e.name} />)}</datalist>
);

// ---------------------------------------------------------------- 🏋🏾‍♀️ the workout in progress

function useElapsed(from: string | null) {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(t); }, []);
  if (!from) return '';
  const m = Math.max(0, Math.round((Date.now() - new Date(from).getTime()) / 60000));
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m} min`;
}

function Active({ w, exercises, reload }: { w: Workout; exercises: Exercise[]; reload: () => Promise<void> }) {
  const { err, act } = useAct(reload);
  const [pick, setPick] = useState('');
  const [kind, setKind] = useState<ExerciseKind>('weight');
  const elapsed = useElapsed(w.startedAt);
  const ticked = w.exercises.reduce((n, x) => n + x.sets.filter((s) => s.done).length, 0);
  const total = w.exercises.reduce((n, x) => n + x.sets.length, 0);
  const isNew = pick.trim() && !exercises.some((e) => e.name.toLowerCase() === pick.trim().toLowerCase());
  const add = () => {
    const n = pick.trim();
    if (!n) return Promise.resolve();
    const found = exercises.find((e) => e.name.toLowerCase() === n.toLowerCase());
    setPick('');
    return api.addWorkoutExercise(w.id, found ? { exerciseId: found.id } : { name: n, kind });
  };
  return (
    <div className="ct-card gym-active">
      <div className="gym-active-head">
        <input className="gym-title-input" defaultValue={w.name} onBlur={(e) => e.target.value.trim() && e.target.value !== w.name && act(() => api.updateWorkout(w.id, { name: e.target.value }))} aria-label="Workout name" />
        <span className="gym-live">● {elapsed}</span>
      </div>
      <div className="routine-bar"><span style={{ width: `${total ? (ticked / total) * 100 : 0}%` }} /></div>
      {w.exercises.map((x) => <ExerciseCard key={x.exercise.id} w={w} x={x} act={act} />)}
      <form className="routine-add gym-add" onSubmit={(e) => { e.preventDefault(); act(add); }}>
        <input className="ct-input" list="gym-exercises" placeholder="Add an exercise" value={pick} onChange={(e) => setPick(e.target.value)} />
        {isNew && (
          <select className="ct-input" value={kind} onChange={(e) => setKind(e.target.value as ExerciseKind)} aria-label="Type">
            <option value="weight">kg × reps</option><option value="reps">reps only</option><option value="time">seconds</option>
          </select>
        )}
        <button className="ct-btn">Add</button>
      </form>
      <ExerciseList exercises={exercises} />
      <button className="ct-cta" disabled={!ticked} onClick={() => act(async () => { await api.finishWorkout(w.id); api.progressChanged(); })}>🏁 Finish workout{ticked ? ` · ${ticked} set${ticked === 1 ? '' : 's'}` : ''}</button>
      <div className="gym-foot">
        <small className="ct-muted">Sets you don't tick are dropped when you finish.</small>
        <button className="ct-link gym-danger" onClick={() => confirm('Discard this workout?') && act(() => api.discardWorkout(w.id))}>Discard</button>
      </div>
      {err && <p className="ct-error">⚠ {err}</p>}
    </div>
  );
}

function ExerciseCard({ w, x, act }: { w: Workout; x: WorkoutExercise; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const k = x.exercise.kind;
  const h = x.hint;
  const applyHint = () => act(async () => {
    for (const s of x.sets.filter((s) => !s.done)) await api.updateSet(s.id, h!.next);
  });
  return (
    <div className={`gym-ex ${h?.stale ? 'is-stale' : ''}`}>
      <div className="gym-ex-head">
        <strong>{x.exercise.name}</strong>
        {h?.stale && <span className="gym-tag is-stale">needs a push</span>}
        <button className="routine-mini" onClick={() => act(() => api.removeWorkoutExercise(w.id, x.exercise.id))} aria-label={`Remove ${x.exercise.name}`}>✕</button>
      </div>
      {x.last && <small className="gym-last">Last time ({short(x.last.date)}): {x.last.sets.map((s) => fmtSet(k, s)).join(' · ')}</small>}
      {h && (
        <div className="gym-hint">
          💡 {h.suggestion}{h.stale ? ` (no progress in ${h.sinceProgress} sessions)` : ''}
          <button className="ct-link" onClick={applyHint}>Use</button>
        </div>
      )}
      <div className="gym-sets">
        <div className="gym-set gym-set-head"><span>Set</span>{k === 'weight' && <span>kg</span>}{k !== 'time' ? <span>Reps</span> : <span>Seconds</span>}<span /></div>
        {x.sets.map((s, i) => <SetRow key={s.id} s={s} n={i + 1} kind={k} act={act} />)}
      </div>
      <button className="ct-link" onClick={() => act(() => api.addSet(w.id, x.exercise.id))}>＋ Set</button>
    </div>
  );
}

function SetRow({ s, n, kind, act }: { s: SetEntry; n: number; kind: ExerciseKind; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [weight, setWeight] = useState(kg(s.weight));
  const [reps, setReps] = useState(s.reps === null ? '' : String(s.reps));
  const [secs, setSecs] = useState(s.seconds === null ? '' : String(s.seconds));
  useEffect(() => { setWeight(kg(s.weight)); setReps(s.reps === null ? '' : String(s.reps)); setSecs(s.seconds === null ? '' : String(s.seconds)); }, [s.weight, s.reps, s.seconds]);
  const vals = () => ({
    weight: kind === 'weight' && weight !== '' ? Number(weight) : null,
    reps: kind !== 'time' && reps !== '' ? Number(reps) : null,
    seconds: kind === 'time' && secs !== '' ? Number(secs) : null,
  });
  const save = () => {
    const v = vals();
    if (v.weight === s.weight && v.reps === s.reps && v.seconds === s.seconds) return;
    act(() => api.updateSet(s.id, v));
  };
  return (
    <div className={`gym-set ${s.done ? 'is-done' : ''}`}>
      <span className="gym-set-n">{n}</span>
      {kind === 'weight' && <input className="ct-input gym-num" inputMode="decimal" type="number" step="0.25" min={0} value={weight} placeholder="–" onChange={(e) => setWeight(e.target.value)} onBlur={save} aria-label={`Set ${n} kg`} />}
      {kind !== 'time'
        ? <input className="ct-input gym-num" inputMode="numeric" type="number" min={0} value={reps} placeholder="–" onChange={(e) => setReps(e.target.value)} onBlur={save} aria-label={`Set ${n} reps`} />
        : <input className="ct-input gym-num" inputMode="numeric" type="number" min={0} value={secs} placeholder="–" onChange={(e) => setSecs(e.target.value)} onBlur={save} aria-label={`Set ${n} seconds`} />}
      <span className="gym-set-btns">
        <button className={`gym-tick ${s.done ? 'is-on' : ''}`} onClick={() => act(() => api.updateSet(s.id, { ...vals(), done: !s.done }))} aria-label={s.done ? `Untick set ${n}` : `Tick set ${n}`}>✓</button>
        <button className="ct-del" onClick={() => act(() => api.deleteSet(s.id))} aria-label={`Delete set ${n}`}>✕</button>
      </span>
    </div>
  );
}

// ---------------------------------------------------------------- 📜 history

function History({ state, reload }: { state: GymState; reload: () => Promise<void> }) {
  const { err, act } = useAct(reload);
  const [open, setOpen] = useState<number | null>(null);
  if (!state.recent.length) return null;
  return (
    <div className="ct-card">
      <div className="ct-card-title">Recent</div>
      <ul className="gym-history">
        {state.recent.map((w) => (
          <li key={w.id}>
            <button className="gym-hrow" onClick={() => setOpen(open === w.id ? null : w.id)}>
              <span className="gym-hemoji">{emoji(w.type)}</span>
              <span className="gym-hbody">
                <strong>{w.name}</strong>
                <small>{short(w.date)}{w.setCount ? ` · ${w.setCount} sets` : ''}{w.durationS ? ` · ${mins(w.durationS)}` : ''}{km(w.distanceM) ? ` · ${km(w.distanceM)}` : ''}{w.avgHr ? ` · ♥ ${Math.round(w.avgHr)}` : ''}{w.source === 'garmin' || w.garminId ? ' · ⌚' : ''}</small>
              </span>
              {w.prs.length > 0 && <span className="gym-tag is-pr">🏆 {w.prs.length}</span>}
            </button>
            {open === w.id && (
              <div className="gym-hdetail">
                {w.exercises.map((x) => (
                  <div key={x.exercise.id}><b>{x.exercise.name}{x.pr ? ' 🏆' : ''}</b> {x.sets.map((s) => fmtSet(x.exercise.kind, s)).join(' · ')}</div>
                ))}
                {!w.exercises.length && <div className="ct-muted">No sets on this one.</div>}
                <div className="gym-start-row">
                  {w.exercises.length > 0 && <button className="ct-chipbtn" onClick={() => act(() => api.templateFromWorkout(w.id))}>Save as a saved workout</button>}
                  <button className="ct-link gym-danger" onClick={() => confirm(`Delete ${w.name} on ${short(w.date)}?`) && act(async () => { await api.deleteWorkout(w.id); api.progressChanged(); })}>Delete</button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {err && <p className="ct-error">⚠ {err}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- 📈 progressive overload

function Progress({ state, reload }: { state: GymState; reload: () => Promise<void> }) {
  const { err, act } = useAct(reload);
  const [edit, setEdit] = useState(false);
  const row = (h: OverloadHint) => (
    <li key={h.exerciseId} className={h.stale ? 'is-stale' : ''}>
      <div className="gym-prow-top">
        <strong>{h.name}</strong>
        <span className={`gym-tag ${h.stale ? 'is-stale' : h.sinceProgress === 0 ? 'is-pr' : ''}`}>
          {h.sinceProgress === 0 ? 'progressing ↑' : `${h.sinceProgress} session${h.sinceProgress === 1 ? '' : 's'} flat`}
        </span>
      </div>
      <small>Best {h.best} · last {short(h.lastDate)} · 💡 {h.suggestion}</small>
    </li>
  );
  return (
    <>
      <div className="ct-card">
        <div className="ct-card-title">Progressive overload</div>
        {state.overload.length === 0
          ? <p className="ct-muted">Log a couple of workouts and I'll track every exercise. If one stays the same for {state.settings.staleAfter} sessions, I'll flag it and tell you what to try next.</p>
          : <ul className="gym-progress">{state.overload.map(row)}</ul>}
        <p className="ct-muted"><small>Progress means beating your best set (weight × reps) or your total for the session. Rule of thumb: add a rep each time up to 12, then add weight and drop back to 8.</small></p>
      </div>
      <div className="ct-card">
        <div className="ct-card-title">Exercises <button className="ct-link" onClick={() => setEdit(!edit)}>{edit ? 'Done' : '✎ Edit'}</button></div>
        {edit ? (
          <>
            <p className="ct-muted"><small>Rename one to another's name to merge them (handy when Garmin calls it something else).</small></p>
            <ul className="gym-exlist">
              {state.exercises.map((e) => (
                <li key={e.id}>
                  <input className="ct-input" defaultValue={e.name} onBlur={(ev) => ev.target.value.trim() && ev.target.value !== e.name && act(() => api.updateExercise(e.id, { name: ev.target.value }))} aria-label="Name" />
                  <select className="ct-input" value={e.kind} onChange={(ev) => act(() => api.updateExercise(e.id, { kind: ev.target.value as ExerciseKind }))} aria-label="Type">
                    <option value="weight">kg × reps</option><option value="reps">reps</option><option value="time">seconds</option>
                  </select>
                  <input className="ct-input gym-num" type="number" step="0.25" min={0.25} defaultValue={e.increment} onBlur={(ev) => Number(ev.target.value) !== e.increment && act(() => api.updateExercise(e.id, { increment: Number(ev.target.value) }))} aria-label="Step up by" title="Step up by" />
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="ct-muted">{state.exercises.length} exercises. Add new ones while you train.</p>
        )}
        {err && <p className="ct-error">⚠ {err}</p>}
      </div>
    </>
  );
}

// ---------------------------------------------------------------- ⌚ Garmin

function Bars({ days, value, goal, fmt }: { days: GarminDay[]; value: (d: GarminDay) => number | null; goal?: (d: GarminDay) => number | null; fmt: (n: number) => string }) {
  const vals = days.map(value);
  const max = Math.max(1, ...vals.map((v) => v ?? 0), ...days.map((d) => goal?.(d) ?? 0));
  return (
    <div className="gym-bars">
      {days.map((d, i) => {
        const v = vals[i];
        const hit = goal && v !== null && (goal(d) ?? Infinity) <= v;
        return (
          <div key={d.date} className="gym-bar" title={`${short(d.date)}: ${v === null ? 'no data' : fmt(v)}`}>
            <span className={hit ? 'is-hit' : ''} style={{ height: `${v ? Math.max(4, (v / max) * 100) : 0}%` }} />
            <small>{new Date(`${d.date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'narrow' })}</small>
          </div>
        );
      })}
    </div>
  );
}

function Health({ state, reload }: { state: GymState; reload: () => Promise<void> }) {
  const g = state.garmin;
  const days = state.days;
  const last = [...days].reverse().find((d) => d.steps !== null || d.sleepS !== null) ?? null;
  const lastSleep = [...days].reverse().find((d) => d.sleepS !== null) ?? null;
  if (!g.connected) return <Connect state={state} reload={reload} />;
  return (
    <>
      <div className="ct-card gym-health">
        <div className="ct-card-title">{last ? (last.date === today() ? 'Today' : short(last.date)) : 'Garmin'}</div>
        {!last ? <p className="ct-muted">Nothing synced yet{g.syncing ? '… syncing now' : ''}.</p> : (
          <div className="gym-tiles">
            <div className="gym-tile"><small>Steps</small><strong>{last.steps?.toLocaleString('en-GB') ?? '–'}</strong>{last.stepGoal ? <em>of {last.stepGoal.toLocaleString('en-GB')}</em> : null}</div>
            <div className="gym-tile"><small>Sleep</small><strong>{hours(lastSleep?.sleepS ?? null)}</strong>{lastSleep?.sleepScore ? <em>score {lastSleep.sleepScore}</em> : null}</div>
            <div className="gym-tile"><small>HRV</small><strong>{lastSleep?.hrv ?? last.hrv ?? '–'}</strong>{(lastSleep?.hrvStatus ?? last.hrvStatus) ? <em>{(lastSleep?.hrvStatus ?? last.hrvStatus)!.toLowerCase()}</em> : null}</div>
            <div className="gym-tile"><small>Resting HR</small><strong>{last.restingHr ?? '–'}</strong><em>bpm</em></div>
            <div className="gym-tile"><small>Body battery</small><strong>{last.bodyBattery ?? '–'}</strong></div>
          </div>
        )}
      </div>
      {days.length > 1 && (
        <div className="ct-card">
          <div className="ct-card-title">Last 2 weeks</div>
          <div className="gym-chart-label">Steps <small>(pink = goal hit)</small></div>
          <Bars days={days} value={(d) => d.steps} goal={(d) => d.stepGoal} fmt={(n) => `${n.toLocaleString('en-GB')} steps`} />
          <div className="gym-chart-label">Sleep</div>
          <Bars days={days} value={(d) => d.sleepS} fmt={(n) => hours(n)} />
        </div>
      )}
      <SyncRow state={state} reload={reload} />
    </>
  );
}

function SyncRow({ state, reload }: { state: GymState; reload: () => Promise<void> }) {
  const { err, act } = useAct(reload);
  const g = state.garmin;
  return (
    <div className="gym-syncrow">
      <small className="ct-muted">{g.syncing ? 'Syncing with Garmin…' : g.lastSync ? `Synced ${new Date(g.lastSync).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}` : 'Not synced yet'}{state.settings.autoSync ? ' · every 30 min' : ''}</small>
      <button className="ct-chipbtn" disabled={g.syncing} onClick={() => act(async () => { await api.garminSync(); api.progressChanged(); })}>↻ Sync now</button>
      {(err || g.error) && <p className="ct-error">⚠ {err ?? g.error}</p>}
    </div>
  );
}

function Connect({ state, reload }: { state: GymState; reload: () => Promise<void> }) {
  const { err, act } = useAct(reload);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const g = state.garmin;
  const run = (fn: () => Promise<unknown>) => { setBusy(true); act(fn).finally(() => setBusy(false)); };
  return (
    <div className="ct-card">
      <div className="ct-card-title">Connect Garmin</div>
      <p className="ct-muted">Your workouts, sleep, HRV and steps come straight from Garmin Connect to this Mac. Nothing goes anywhere else.</p>
      {!g.installed && <p className="ct-warn">The Garmin helper isn't installed on this Mac yet.</p>}
      <ol className="gym-steps">
        <li className={g.hasCredentials ? 'is-done' : ''}>
          Add your Garmin login to <code>apps/server/.env</code> yourself (please don't paste it into a chat), then restart the server:
          <pre>GARMIN_EMAIL=you@example.com{'\n'}GARMIN_PASSWORD=your-garmin-password</pre>
          {g.hasCredentials && <b>✓ Found</b>}
        </li>
        <li>
          {g.needsCode ? (
            <form className="routine-add" onSubmit={(e) => { e.preventDefault(); run(() => api.garminCode(code)); }}>
              <input className="ct-input" inputMode="numeric" autoComplete="one-time-code" placeholder="Code from Garmin" value={code} onChange={(e) => setCode(e.target.value)} />
              <button className="ct-btn" disabled={busy}>{busy ? 'Checking…' : 'Confirm'}</button>
            </form>
          ) : (
            <>Press connect. If Garmin sends you a code, type it in here. <button className="ct-btn" disabled={!g.hasCredentials || !g.installed || busy} onClick={() => run(() => api.garminConnect())}>{busy ? 'Connecting…' : '⌚ Connect'}</button></>
          )}
        </li>
      </ol>
      <p className="ct-muted"><small>MA saves a login token (not your password) in its data folder, so you only do this once. The first sync brings in the last 30 days.</small></p>
      {(err || g.error) && <p className="ct-error">⚠ {err ?? g.error}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- ⚙️ settings

function Settings({ state, reload }: { state: GymState; reload: () => Promise<void> }) {
  const { err, act } = useAct(reload);
  const s = state.settings;
  return (
    <div className="ct-card">
      <div className="ct-card-title">Gym settings</div>
      <div className="ct-form">
        <label className="news-field"><span>Weekly target</span>
          <select className="ct-input" value={s.weeklyTarget} onChange={(e) => act(() => api.saveGymSettings({ weeklyTarget: Number(e.target.value) }))}>
            {[1, 2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n} workout{n === 1 ? '' : 's'} a week</option>)}
          </select>
        </label>
        <label className="news-field"><span>Flag after</span>
          <select className="ct-input" value={s.staleAfter} onChange={(e) => act(() => api.saveGymSettings({ staleAfter: Number(e.target.value) }))}>
            {[2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n} sessions without progress</option>)}
          </select>
        </label>
        <label className="news-field"><span>Garmin</span>
          <span className="gym-toggle"><input type="checkbox" checked={s.autoSync} onChange={(e) => act(() => api.saveGymSettings({ autoSync: e.target.checked }))} /> Sync every 30 minutes (06:00–23:00)</span>
        </label>
        {state.garmin.connected && (
          <div className="gym-start-row">
            <span className="ct-muted">⌚ Garmin connected</span>
            <button className="ct-link gym-danger" onClick={() => confirm('Disconnect Garmin? Your synced workouts stay in MA.') && act(() => api.garminDisconnect())}>Disconnect</button>
          </div>
        )}
      </div>
      <p className="ct-muted"><small>Workouts count towards the target whether you log them here or Garmin picks them up. Walks count when they're 30 minutes or more.</small></p>
      {err && <p className="ct-error">⚠ {err}</p>}
    </div>
  );
}
