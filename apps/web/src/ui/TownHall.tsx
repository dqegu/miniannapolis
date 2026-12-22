import { useCallback, useEffect, useState } from 'react';
import {
  LIFE_AREAS, QUEST_STEPS,
  type DreamProfile, type Goal, type GoalTier, type LifeAreaId, type ProfileDraft, type Sprint, type TownHallState, type WeeklyAction,
} from '@ma/shared';
import * as api from './api';

// ---------------------------------------------------------------- helpers

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
const mondayOf = (date: string) => addDays(date, -((new Date(`${date}T12:00:00`).getDay() + 6) % 7));
const daysBetween = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 864e5);
const long = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
/** Is today the last day of one of the sprint's weeks (review day)? */
export const isReviewDay = (s: Sprint | null, today = ymd(new Date())) => !!s && today >= s.start && today <= s.end && daysBetween(s.start, today) % 7 === 6;
const short = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const areaOf = (id: LifeAreaId) => LIFE_AREAS.find((a) => a.id === id)!;
const TIER_LABEL: Record<GoalTier, string> = { necessary: 'Necessary', want: 'Want', nice: 'Nice to have' };
const AREA_COLOURS: Record<LifeAreaId, string> = {
  health: '#ff5fa8', mind: '#9b5cff', career: '#3fb8ff', money: '#2fd3a0', love: '#ff7a9c', people: '#ffb13d', home: '#c38bff', fun: '#20d4e8',
};

export function weekScore(actions: WeeklyAction[], week: number) {
  const list = actions.filter((a) => a.week === week);
  const done = list.filter((a) => a.done).length;
  return { done, total: list.length, pct: list.length ? Math.round((done / list.length) * 100) : null };
}
const weekDates = (s: Sprint, week: number) => [addDays(s.start, (week - 1) * 7), addDays(s.start, (week - 1) * 7 + 6)] as const;

function useTownHall() {
  const [state, setState] = useState<TownHallState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setError(null);
      setState(await api.getTownHall());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the MiniAnnapolis server');
    }
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);
  return { state, setState, error, reload };
}
type Ctx = { state: TownHallState; setState: (s: TownHallState) => void; reload: () => Promise<void> };

function Mayor({ children, name = 'Mayor Anna' }: { children: React.ReactNode; name?: string }) {
  return (
    <div className="speech th-talk">
      <div className="speech-avatar" aria-hidden>👩🏾</div>
      <div>
        <div className="speech-name">{name}</div>
        <div className="speech-text">{children}</div>
      </div>
    </div>
  );
}

/** A textarea that saves when you leave it. */
function Field({ value, onSave, placeholder, rows = 2, className = '' }: { value: string; onSave: (v: string) => void; placeholder?: string; rows?: number; className?: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value]);
  return (
    <textarea className={`ct-input th-area ${className}`} rows={rows} value={v} placeholder={placeholder} onChange={(e) => setV(e.target.value)} onBlur={() => v !== value && onSave(v)} />
  );
}

// ---------------------------------------------------------------- panel

type Tab = 'dream' | 'goals' | 'sprint' | 'review';

export function TownHall() {
  const { state, setState, error, reload } = useTownHall();
  const [tab, setTab] = useState<Tab>(() => (new URLSearchParams(location.search).get('tab') as Tab) || 'dream');

  if (error) return <p className="ct-error">⚠ {error}. Is the server running?</p>;
  if (!state) return <p className="ct-muted">Opening the Town Hall…</p>;
  const ctx: Ctx = { state, setState, reload };

  return (
    <div className="ct th">
      <div className="ct-tabs th-tabs" role="tablist">
        {([
          ['dream', '🌈', 'Dream life'],
          ['goals', '🎯', 'Goals'],
          ['sprint', '🏁', 'Sprint'],
          ['review', '📋', 'Review'],
        ] as const).map(([id, e, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={`${tab === id ? 'is-on' : ''} ${id === 'review' && isReviewDay(state.sprint) ? 'th-due' : ''}`} onClick={() => setTab(id)}>
            <span>{e}</span> {label}
          </button>
        ))}
      </div>
      {tab === 'dream' && <DreamTab {...ctx} goTo={setTab} />}
      {tab === 'goals' && <GoalsTab {...ctx} />}
      {tab === 'sprint' && <SprintTab {...ctx} goTo={setTab} />}
      {tab === 'review' && <ReviewTab {...ctx} goTo={setTab} />}
    </div>
  );
}

// ---------------------------------------------------------------- 🌈 Dream life

function Wheel({ profile, onPick, picked }: { profile: DreamProfile; onPick: (a: LifeAreaId) => void; picked: LifeAreaId | null }) {
  const n = LIFE_AREAS.length, R = 92, c = 110;
  const wedge = (i: number, r: number) => {
    const a0 = (i / n) * Math.PI * 2 - Math.PI / 2, a1 = ((i + 1) / n) * Math.PI * 2 - Math.PI / 2;
    return `M${c},${c} L${c + r * Math.cos(a0)},${c + r * Math.sin(a0)} A${r},${r} 0 0 1 ${c + r * Math.cos(a1)},${c + r * Math.sin(a1)} Z`;
  };
  return (
    <svg className="th-wheel" viewBox="0 0 220 220" role="img" aria-label="Wheel of Life">
      {[0.25, 0.5, 0.75, 1].map((k) => <circle key={k} cx={c} cy={c} r={R * k} className="th-wheel-ring" />)}
      {LIFE_AREAS.map((a, i) => {
        const s = profile.areas.find((x) => x.area === a.id)?.satisfaction ?? 0;
        const mid = ((i + 0.5) / n) * Math.PI * 2 - Math.PI / 2;
        return (
          <g key={a.id} className={`th-wedge ${picked === a.id ? 'is-on' : ''}`} onClick={() => onPick(a.id)}>
            <path d={wedge(i, R)} className="th-wedge-bg" />
            {s > 0 && <path d={wedge(i, (R * s) / 10)} fill={AREA_COLOURS[a.id]} className="th-wedge-fill" />}
            <text x={c + (R + 11) * Math.cos(mid)} y={c + (R + 11) * Math.sin(mid)} className="th-wedge-emoji">{a.emoji}</text>
            {s > 0 && <text x={c + R * 0.62 * Math.cos(mid)} y={c + R * 0.62 * Math.sin(mid)} className="th-wedge-num">{s}</text>}
          </g>
        );
      })}
    </svg>
  );
}

function DreamTab({ state, setState, reload, goTo }: Ctx & { goTo: (t: Tab) => void }) {
  const [step, setStep] = useState<string | null>(null);
  const [picked, setPicked] = useState<LifeAreaId | null>(null);
  const [drafting, setDrafting] = useState(false);
  const [draft, setDraft] = useState<ProfileDraft | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { profile, quest } = state;

  const save = async (p: Partial<DreamProfile>) => setState({ ...state, profile: await api.saveProfile(p) });
  const answered = (id: string) => Object.values(quest[id] ?? {}).filter((v) => v.trim()).length;
  const scored = profile.areas.filter((a) => a.satisfaction).length;
  const sessionsDone = QUEST_STEPS.filter((s) => answered(s.id) >= s.prompts.length - 1).length + (scored === LIFE_AREAS.length ? 1 : 0);
  const anyAnswer = QUEST_STEPS.some((s) => answered(s.id) > 0);
  const isEmpty = !profile.summary && profile.areas.every((a) => !a.vision);

  if (draft) return <DraftReview draft={draft} state={state} onDone={async () => { setDraft(null); await reload(); goTo('dream'); }} onCancel={() => setDraft(null)} />;
  if (step === 'wheel') return <WheelStep profile={profile} save={save} onBack={() => setStep(null)} />;
  if (step) return <QuestStep stepId={step} state={state} setState={setState} onBack={() => setStep(null)} />;

  const runDraft = async () => {
    setDrafting(true);
    setErr(null);
    try {
      setDraft(await api.draftProfile());
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not draft');
    } finally {
      setDrafting(false);
    }
  };

  const area = picked ? profile.areas.find((a) => a.area === picked)! : null;

  return (
    <div className="th-stack">
      {isEmpty && (
        <Mayor>
          Welcome to the Town Hall! Before we set goals, let’s find out what you actually want. Do the <b>Discovery Quest</b> below, one session at a
          time, then I’ll write up your Dream Life Profile.
        </Mayor>
      )}

      {!isEmpty && (
        <div className="ct-card th-iam">
          <div className="ct-card-title">✨ I am</div>
          <Field value={profile.summary} rows={3} className="th-iam-text" placeholder="I am…" onSave={(summary) => save({ summary })} />
          {profile.themes.length > 0 && (
            <div className="th-themes">{profile.themes.map((t) => <span key={t} className="th-theme">{t}</span>)}</div>
          )}
        </div>
      )}

      <div className="ct-card th-wheelcard">
        <Wheel profile={profile} picked={picked} onPick={(a) => setPicked(picked === a ? null : a)} />
        <div className="th-wheel-side">
          {area ? (
            <>
              <div className="th-area-name" style={{ color: AREA_COLOURS[area.area] }}>{areaOf(area.area).emoji} {areaOf(area.area).name}</div>
              <label className="th-label">My dream, as if it’s already true</label>
              <Field key={`v${area.area}`} value={area.vision} rows={4} placeholder="I wake up…" onSave={(vision) => save({ areas: [{ ...area, vision }] })} />
              <label className="th-label">In 5 years</label>
              <Field key={`c${area.area}`} value={area.chapter} placeholder="One sentence" onSave={(chapter) => save({ areas: [{ ...area, chapter }] })} />
            </>
          ) : (
            <p className="ct-muted">Tap a slice of the wheel to see or write your dream for that part of life.</p>
          )}
        </div>
      </div>

      <div className="ct-card">
        <div className="ct-card-title">🗺️ Discovery Quest · {sessionsDone}/5</div>
        <div className="th-quest">
          {QUEST_STEPS.map((s, i) => {
            const n = answered(s.id);
            return (
              <button key={s.id} className={`th-qstep ${n >= s.prompts.length - 1 ? 'is-done' : n ? 'is-half' : ''}`} onClick={() => setStep(s.id)}>
                <span className="th-qnum">{n >= s.prompts.length - 1 ? '♥' : i + 1}</span>
                <span className="th-qtitle">{s.emoji} {s.title}</span>
                <small>{n}/{s.prompts.length}</small>
              </button>
            );
          })}
          <button className={`th-qstep ${scored === LIFE_AREAS.length ? 'is-done' : scored ? 'is-half' : ''}`} onClick={() => setStep('wheel')}>
            <span className="th-qnum">{scored === LIFE_AREAS.length ? '♥' : 5}</span>
            <span className="th-qtitle">🎡 Wheel of Life</span>
            <small>{scored}/{LIFE_AREAS.length}</small>
          </button>
        </div>
        <button className="ct-btn th-draft" onClick={runDraft} disabled={!state.aiReady || !anyAnswer || drafting}>
          {drafting ? '✍️ Writing your profile… (about a minute)' : isEmpty ? '✨ Write my Dream Life Profile' : '✨ Redraft my profile from my answers'}
        </button>
        {!state.aiReady && <p className="ct-muted th-note">Claude isn’t connected yet. Your answers are saved, and drafting will work once it is.</p>}
        {state.aiReady && !anyAnswer && <p className="ct-muted th-note">Answer at least one session first.</p>}
        {err && <p className="ct-error">⚠ {err}</p>}
      </div>
    </div>
  );
}

function QuestStep({ stepId, state, setState, onBack }: { stepId: string; state: TownHallState; setState: (s: TownHallState) => void; onBack: () => void }) {
  const step = QUEST_STEPS.find((s) => s.id === stepId)!;
  const [answers, setAnswers] = useState<Record<string, string>>(state.quest[stepId] ?? {});
  const [saved, setSaved] = useState(true);
  const persist = async (next: Record<string, string>) => {
    setState({ ...state, quest: await api.saveQuestStep(stepId, next) });
    setSaved(true);
  };
  return (
    <div className="th-stack">
      <button className="ct-link th-back" onClick={async () => { if (!saved) await persist(answers); onBack(); }}>‹ Discovery Quest</button>
      <h4 className="th-h">{step.emoji} {step.title}</h4>
      <Mayor name="Mayor Anna">{step.intro} Write as much or as little as you like. There are no wrong answers.</Mayor>
      {step.prompts.map((p) => (
        <div key={p.id} className="ct-card th-prompt">
          <label className="th-q">{p.q}</label>
          <textarea
            className="ct-input th-area"
            rows={4}
            value={answers[p.id] ?? ''}
            onChange={(e) => { setAnswers({ ...answers, [p.id]: e.target.value }); setSaved(false); }}
            onBlur={() => !saved && persist(answers)}
          />
        </div>
      ))}
      <div className="ct-row ct-nav">
        <span className="ct-muted">{saved ? '♥ Saved' : 'Saving when you click away…'}</span>
        <span style={{ flex: 1 }} />
        <button className="ct-btn" onClick={async () => { await persist(answers); onBack(); }}>Done ✨</button>
      </div>
    </div>
  );
}

function WheelStep({ profile, save, onBack }: { profile: DreamProfile; save: (p: Partial<DreamProfile>) => Promise<void>; onBack: () => void }) {
  return (
    <div className="th-stack">
      <button className="ct-link th-back" onClick={onBack}>‹ Discovery Quest</button>
      <h4 className="th-h">🎡 Wheel of Life</h4>
      <Mayor>How satisfied are you with each part of your life right now, from 1 to 10? Be honest: this is the “before” photo.</Mayor>
      <div className="ct-card">
        {profile.areas.map((a) => (
          <div key={a.area} className="th-slider">
            <span className="th-slider-name">{areaOf(a.area).emoji} {areaOf(a.area).name}</span>
            <input
              type="range" min={1} max={10} value={a.satisfaction ?? 5}
              style={{ accentColor: AREA_COLOURS[a.area], opacity: a.satisfaction ? 1 : 0.45 }}
              onChange={(e) => save({ areas: [{ ...a, satisfaction: Number(e.target.value) }] })}
            />
            <b style={{ color: AREA_COLOURS[a.area] }}>{a.satisfaction ?? '–'}</b>
          </div>
        ))}
      </div>
      <div className="ct-row ct-nav"><span style={{ flex: 1 }} /><button className="ct-btn" onClick={onBack}>Done ✨</button></div>
    </div>
  );
}

function DraftReview({ draft, state, onDone, onCancel }: { draft: ProfileDraft; state: TownHallState; onDone: () => Promise<void>; onCancel: () => void }) {
  const [useSummary, setUseSummary] = useState(true);
  const [areas, setAreas] = useState<Set<string>>(new Set(draft.areas.map((a) => a.area)));
  const existing = new Set(state.goals.map((g) => g.title.toLowerCase()));
  const [goals, setGoals] = useState<Set<number>>(new Set(draft.suggestedGoals.map((_, i) => i).filter((i) => !existing.has(draft.suggestedGoals[i].title.toLowerCase()))));
  const [saving, setSaving] = useState(false);
  const toggle = <T,>(set: Set<T>, v: T) => { const n = new Set(set); if (n.has(v)) n.delete(v); else n.add(v); return n; };

  const accept = async () => {
    setSaving(true);
    try {
      await api.saveProfile({
        ...(useSummary ? { summary: draft.summary, themes: draft.themes } : {}),
        areas: draft.areas.filter((a) => areas.has(a.area)).map((a) => ({ ...a, satisfaction: state.profile.areas.find((x) => x.area === a.area)?.satisfaction ?? null })),
      });
      for (const i of goals) await api.createGoal(draft.suggestedGoals[i]);
      await onDone();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="th-stack">
      <Mayor>Here’s what I heard in your answers. Keep what feels true, untick what doesn’t, and you can edit everything afterwards.</Mayor>
      <label className={`ct-card th-pick ${useSummary ? 'is-on' : ''}`}>
        <input type="checkbox" checked={useSummary} onChange={() => setUseSummary(!useSummary)} />
        <div>
          <div className="ct-card-title">✨ I am</div>
          <p className="th-iam-text">{draft.summary}</p>
          <div className="th-themes">{draft.themes.map((t) => <span key={t} className="th-theme">{t}</span>)}</div>
        </div>
      </label>
      {draft.areas.map((a) => (
        <label key={a.area} className={`ct-card th-pick ${areas.has(a.area) ? 'is-on' : ''}`}>
          <input type="checkbox" checked={areas.has(a.area)} onChange={() => setAreas(toggle(areas, a.area))} />
          <div>
            <div className="th-area-name" style={{ color: AREA_COLOURS[a.area] }}>{areaOf(a.area).emoji} {areaOf(a.area).name}</div>
            <p>{a.vision}</p>
            <small className="ct-muted">In 5 years: {a.chapter}</small>
          </div>
        </label>
      ))}
      <div className="ct-card-title th-sub">🎯 Suggested 1-year goals</div>
      {draft.suggestedGoals.map((g, i) => (
        <label key={i} className={`ct-card th-pick ${goals.has(i) ? 'is-on' : ''}`}>
          <input type="checkbox" checked={goals.has(i)} onChange={() => setGoals(toggle(goals, i))} />
          <div>
            <strong>{areaOf(g.area).emoji} {g.title}</strong> <span className={`th-tier tier-${g.tier}`}>{TIER_LABEL[g.tier]}</span>
            <p className="th-why">Why: {g.why}</p>
          </div>
        </label>
      ))}
      <div className="ct-row ct-nav">
        <button className="ct-link" onClick={onCancel}>Discard</button>
        <span style={{ flex: 1 }} />
        <button className="ct-btn ct-btn-big" onClick={accept} disabled={saving}>{saving ? 'Saving…' : 'Save to my profile ✨'}</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 🎯 Goals

function GoalsTab({ state, reload }: Ctx) {
  const [title, setTitle] = useState('');
  const [area, setArea] = useState<LifeAreaId>('career');
  const [tier, setTier] = useState<GoalTier>('want');
  const [open, setOpen] = useState<number | null>(null);
  const active = state.goals.filter((g) => g.status === 'active');
  const others = state.goals.filter((g) => g.status !== 'active');

  const add = async () => {
    if (!title.trim()) return;
    const g = await api.createGoal({ title, area, tier });
    setTitle('');
    await reload();
    setOpen(g.id);
  };

  return (
    <div className="th-stack">
      <Mayor>
        {active.length === 0
          ? 'Pick 3 to 5 goals for the next year. Fewer is stronger. Each one needs a why you can feel.'
          : active.length > 5
            ? `That’s ${active.length} active goals. Pros pick 3 to 5: park a few so the rest actually happen.`
            : 'Open a goal to add your why, the scene that means it’s done, and the milestones on the way.'}
      </Mayor>
      {(['necessary', 'want', 'nice'] as const).map((t) => {
        const list = active.filter((g) => g.tier === t);
        return list.length ? (
          <div key={t}>
            <div className={`th-tierhead tier-${t}`}>{TIER_LABEL[t]}</div>
            {list.map((g) => <GoalCard key={g.id} goal={g} open={open === g.id} onToggle={() => setOpen(open === g.id ? null : g.id)} reload={reload} />)}
          </div>
        ) : null;
      })}

      <div className="ct-card th-addgoal">
        <input className="ct-input" placeholder="A new 1-year goal…" value={title} onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
        <div className="ct-row">
          <select className="ct-input" value={area} onChange={(e) => setArea(e.target.value as LifeAreaId)}>
            {LIFE_AREAS.map((a) => <option key={a.id} value={a.id}>{a.emoji} {a.name}</option>)}
          </select>
          <select className="ct-input" value={tier} onChange={(e) => setTier(e.target.value as GoalTier)}>
            {(['necessary', 'want', 'nice'] as const).map((t) => <option key={t} value={t}>{TIER_LABEL[t]}</option>)}
          </select>
          <span style={{ flex: 1 }} />
          <button className="ct-btn" onClick={add} disabled={!title.trim()}>Add goal</button>
        </div>
      </div>

      {others.length > 0 && (
        <details className="th-others">
          <summary>Done & parked ({others.length})</summary>
          {others.map((g) => <GoalCard key={g.id} goal={g} open={open === g.id} onToggle={() => setOpen(open === g.id ? null : g.id)} reload={reload} />)}
        </details>
      )}
    </div>
  );
}

function GoalCard({ goal, open, onToggle, reload }: { goal: Goal; open: boolean; onToggle: () => void; reload: () => Promise<void> }) {
  const [ms, setMs] = useState('');
  const save = async (p: Partial<Goal>) => { await api.updateGoal(goal.id, p); await reload(); };
  const doneMs = goal.milestones.filter((m) => m.done).length;
  const a = areaOf(goal.area);
  return (
    <div className={`th-goal ${open ? 'is-open' : ''} is-${goal.status}`} style={{ ['--area' as string]: AREA_COLOURS[goal.area] }}>
      <button className="th-goal-head" onClick={onToggle}>
        <span className="th-goal-emoji">{a.emoji}</span>
        <span className="th-goal-title">{goal.title}</span>
        {goal.milestones.length > 0 && <small className="th-goal-ms">{doneMs}/{goal.milestones.length}</small>}
        {!goal.why && goal.status === 'active' && <small className="th-goal-hint">needs a why</small>}
        <span className="th-caret">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="th-goal-body">
          <label className="th-label">💗 Why I want this (the feeling)</label>
          <Field value={goal.why} placeholder="Because…" onSave={(why) => save({ why })} />
          <label className="th-label">🎬 The scene: a moment that means it’s done</label>
          <Field value={goal.scene} placeholder="I’m standing… someone says…" onSave={(scene) => save({ scene })} />
          <label className="th-label">🌱 The me who has this, every day…</label>
          <Field value={goal.identity} rows={1} placeholder="…reads for 20 minutes, trains 4× a week…" onSave={(identity) => save({ identity })} />
          <label className="th-label">🪜 Milestones</label>
          {goal.milestones.map((m) => (
            <label key={m.id} className={`ct-check ${m.done ? 'is-done' : ''}`}>
              <input type="checkbox" checked={m.done} onChange={() => save({ milestones: goal.milestones.map((x) => (x.id === m.id ? { ...x, done: !x.done } : x)) })} />
              <span className="ct-box" aria-hidden>{m.done ? '♥' : ''}</span>
              <span className="ct-check-text">{m.text}</span>
              <button className="ct-del" aria-label="Remove milestone" onClick={(e) => { e.preventDefault(); save({ milestones: goal.milestones.filter((x) => x.id !== m.id) }); }}>✕</button>
            </label>
          ))}
          <input
            className="ct-input th-full" placeholder="＋ Add a milestone and press Enter" value={ms} onChange={(e) => setMs(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && ms.trim()) {
                save({ milestones: [...goal.milestones, { id: crypto.randomUUID().slice(0, 8), text: ms.trim(), done: false }] });
                setMs('');
              }
            }}
          />
          <div className="ct-row th-goal-actions">
            <select className="ct-input" value={goal.tier} onChange={(e) => save({ tier: e.target.value as GoalTier })}>
              {(['necessary', 'want', 'nice'] as const).map((t) => <option key={t} value={t}>{TIER_LABEL[t]}</option>)}
            </select>
            <span style={{ flex: 1 }} />
            {goal.status === 'active' ? (
              <>
                <button className="ct-chipbtn" onClick={() => save({ status: 'done' })}>🏆 Achieved</button>
                <button className="ct-chipbtn" onClick={() => save({ status: 'parked' })}>Park</button>
              </>
            ) : (
              <button className="ct-chipbtn" onClick={() => save({ status: 'active' })}>Make active</button>
            )}
            <button className="ct-link" onClick={async () => { if (confirm(`Delete “${goal.title}”?`)) { await api.deleteGoal(goal.id); await reload(); } }}>Delete</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- 🏁 Sprint

function WeekStrip({ sprint, actions, current, picked, onPick }: { sprint: Sprint; actions: WeeklyAction[]; current: number; picked: number; onPick: (w: number) => void }) {
  return (
    <div className="th-weeks">
      {Array.from({ length: 12 }, (_, i) => i + 1).map((w) => {
        const { pct } = weekScore(actions, w);
        const win = pct !== null && pct >= 85 && w <= current;
        return (
          <button key={w} title={`Week ${w} · ${short(weekDates(sprint, w)[0])}${pct !== null ? ` · ${pct}%` : ''}`}
            className={`th-week ${w === picked ? 'is-on' : ''} ${w === current ? 'is-now' : ''} ${w > current ? 'is-future' : ''} ${win ? 'is-win' : ''}`}
            onClick={() => onPick(w)}>
            <span className="th-week-bar" style={{ height: `${pct ?? 0}%` }} />
            <span className="th-week-n">{win ? '★' : w}</span>
          </button>
        );
      })}
    </div>
  );
}

function ActionList({ sprint, week, goal, actions, reload, allowWhen = false }: { sprint: Sprint; week: number; goal: Goal | null; actions: WeeklyAction[]; reload: () => Promise<void>; allowWhen?: boolean }) {
  const [text, setText] = useState('');
  const list = actions.filter((a) => a.week === week && a.goalId === (goal?.id ?? null));
  const add = async () => {
    if (!text.trim()) return;
    await api.createAction({ sprintId: sprint.id, week, goalId: goal?.id ?? null, title: text });
    setText('');
    await reload();
  };
  const [d0] = weekDates(sprint, week);
  return (
    <div className="th-actions" style={{ ['--area' as string]: goal ? AREA_COLOURS[goal.area] : 'var(--violet)' }}>
      <div className="th-actions-head">{goal ? `${areaOf(goal.area).emoji} ${goal.title}` : '✦ Other'}</div>
      {list.map((a) => (
        <div key={a.id} className={`ct-check ${a.done ? 'is-done' : ''}`}>
          <label className="th-checkrow">
            <input type="checkbox" checked={a.done} onChange={async () => { await api.updateAction(a.id, { done: !a.done }); await reload(); }} />
            <span className="ct-box" aria-hidden>{a.done ? '♥' : ''}</span>
            <span className="ct-check-text">{a.title}</span>
          </label>
          {allowWhen && (
            <WhenPicker weekStart={d0} value={a.when} onChange={async (when) => { await api.updateAction(a.id, { when }); await reload(); }} />
          )}
          {!allowWhen && a.when && <span className="ct-when">{new Date(a.when).toLocaleDateString('en-GB', { weekday: 'short' })} {a.when.slice(11)}</span>}
          <button className="ct-del" aria-label="Remove" onClick={async () => { await api.deleteAction(a.id); await reload(); }}>✕</button>
        </div>
      ))}
      <input className="ct-input th-full" placeholder="＋ An action for this week, then Enter" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
    </div>
  );
}

function WhenPicker({ weekStart, value, onChange }: { weekStart: string; value: string | null; onChange: (v: string | null) => void }) {
  const day = value?.slice(0, 10) ?? '';
  const time = value?.slice(11) ?? '';
  return (
    <span className="th-when">
      <select className="ct-input" value={day} onChange={(e) => onChange(e.target.value ? `${e.target.value}T${time || '09:00'}` : null)}>
        <option value="">No time</option>
        {Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map((d) => (
          <option key={d} value={d}>{new Date(`${d}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric' })}</option>
        ))}
      </select>
      {day && <input className="ct-input ct-time-in" type="time" value={time} onChange={(e) => e.target.value && onChange(`${day}T${e.target.value}`)} />}
    </span>
  );
}

function SprintTab({ state, reload, goTo }: Ctx & { goTo: (t: Tab) => void }) {
  const { sprint, week, actions, goals } = state;
  const [picked, setPicked] = useState(Math.max(1, week));
  const [editing, setEditing] = useState(false);
  useEffect(() => setPicked(Math.max(1, week)), [week]);
  if (!sprint || editing) return <NewSprint state={state} reload={async () => { setEditing(false); await reload(); }} existing={editing ? sprint : null} goTo={goTo} />;

  const sprintGoals = sprint.goalIds.map((id) => goals.find((g) => g.id === id)).filter(Boolean) as Goal[];
  const s = weekScore(actions, picked);
  const [d0, d1] = weekDates(sprint, picked);
  return (
    <div className="th-stack">
      <div className="th-sprinthead">
        <div>
          <div className="th-big">{week === 0 ? `Starts ${long(sprint.start)}` : `Week ${week} of 12`}</div>
          <small>
            {week === 0
              ? `in ${daysBetween(ymd(new Date()), sprint.start)} day${daysBetween(ymd(new Date()), sprint.start) === 1 ? '' : 's'} · plan your first weeks now`
              : `${short(sprint.start)} – ${short(sprint.end)} · review on ${new Date(`${addDays(sprint.start, 6)}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' })}s`}
          </small>
        </div>
        <button className="ct-chipbtn" onClick={() => setEditing(true)}>Edit sprint</button>
      </div>
      <WeekStrip sprint={sprint} actions={actions} current={week} picked={picked} onPick={setPicked} />
      <div className="ct-card th-score">
        <div>
          <div className="ct-card-title">Week {picked} · {short(d0)} – {short(d1)}</div>
          <small className="ct-muted">85% of your actions done = a winning week ★</small>
        </div>
        <div className={`th-pct ${s.pct !== null && s.pct >= 85 ? 'is-win' : ''}`}>{s.pct === null ? '–' : `${s.pct}%`}<small>{s.done}/{s.total}</small></div>
      </div>
      {sprintGoals.map((g) => <ActionList key={g.id} sprint={sprint} week={picked} goal={g} actions={actions} reload={reload} />)}
      <ActionList sprint={sprint} week={picked} goal={null} actions={actions} reload={reload} />
    </div>
  );
}

function NewSprint({ state, reload, existing, goTo }: { state: TownHallState; reload: () => Promise<void>; existing: Sprint | null; goTo: (t: Tab) => void }) {
  const active = state.goals.filter((g) => g.status === 'active');
  const today = ymd(new Date());
  const nextMonday = addDays(mondayOf(today), 7);
  const firstOfNextMonth = (() => { const d = new Date(); return ymd(new Date(d.getFullYear(), d.getMonth() + 1, 1)); })();
  const canMove = !existing || existing.start > today;
  const [start, setStart] = useState(existing?.start ?? firstOfNextMonth);
  const [ids, setIds] = useState<number[]>(existing?.goalIds ?? active.slice(0, 3).map((g) => g.id));
  const [err, setErr] = useState<string | null>(null);
  const toggle = (id: number) => setIds(ids.includes(id) ? ids.filter((x) => x !== id) : ids.length < 3 ? [...ids, id] : ids);

  if (!active.length) {
    return (
      <div className="th-stack">
        <Mayor>A sprint is 12 weeks of focus on 1 to 3 goals. You don’t have any goals yet, so let’s set those first.</Mayor>
        <button className="ct-cta" onClick={() => goTo('goals')}>🎯 Set my goals</button>
      </div>
    );
  }

  const go = async () => {
    setErr(null);
    try {
      if (existing) await api.updateSprint(existing.id, { goalIds: ids, ...(start !== existing.start ? { start } : {}) });
      else await api.createSprint(start, ids);
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save');
    }
  };

  return (
    <div className="th-stack">
      <Mayor>
        {existing
          ? canMove ? 'Change the start date or which goals this sprint is about. Anything you’ve already planned moves with it.' : 'Change which goals this sprint is about, or end it early.'
          : '12 weeks is long enough to change something real and short enough to feel urgent. Pick up to 3 goals to focus on.'}
      </Mayor>
      {canMove && (
        <div className="ct-card">
          <div className="ct-card-title">Starts on</div>
          <div className="ct-row">
            {[
              ['Today', today],
              ['Next Monday', nextMonday],
              [`1 ${new Date(`${firstOfNextMonth}T12:00:00`).toLocaleDateString('en-GB', { month: 'short' })}`, firstOfNextMonth],
            ].map(([label, d]) => (
              <button key={label} className={`ct-chipbtn ${start === d ? 'is-on' : ''}`} onClick={() => setStart(d)}>{label}</button>
            ))}
            <input className="ct-input" type="date" min={today} value={start} onChange={(e) => e.target.value && setStart(e.target.value)} />
          </div>
          <p className="ct-muted th-note">
            {long(start)} → {long(addDays(start, 83))}. Each sprint week runs {new Date(`${start}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' })} to{' '}
            {new Date(`${addDays(start, 6)}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' })}, and your weekly review is on the {new Date(`${addDays(start, 6)}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long' })}.
          </p>
        </div>
      )}
      <div className="ct-card">
        <div className="ct-card-title">Focus goals · {ids.length}/3</div>
        {active.map((g) => (
          <label key={g.id} className={`ct-check ${ids.includes(g.id) ? 'is-picked' : 'th-dim'}`}>
            <input type="checkbox" checked={ids.includes(g.id)} onChange={() => toggle(g.id)} />
            <span className="ct-box" aria-hidden>{ids.includes(g.id) ? '♥' : ''}</span>
            <span className="ct-check-text">{areaOf(g.area).emoji} {g.title}</span>
            <span className={`th-tier tier-${g.tier}`}>{TIER_LABEL[g.tier]}</span>
          </label>
        ))}
      </div>
      {err && <p className="ct-error">⚠ {err}</p>}
      <div className="ct-row ct-nav">
        {existing && !canMove && (
          <button className="ct-link" onClick={async () => {
            if (!confirm('End this sprint now? Its weeks and scores are kept.')) return;
            await api.updateSprint(existing.id, { end: addDays(ymd(new Date()), -1) });
            await reload();
          }}>End sprint early</button>
        )}
        <span style={{ flex: 1 }} />
        {existing && <button className="ct-link" onClick={() => reload()}>Cancel</button>}
        <button className="ct-btn ct-btn-big" onClick={go} disabled={!ids.length}>{existing ? 'Save' : 'Start my sprint 🏁'}</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- 📋 Sunday review

function ReviewTab({ state, reload, goTo }: Ctx & { goTo: (t: Tab) => void }) {
  const { sprint, week, actions, goals, reviews } = state;
  const [step, setStep] = useState(0);
  const existing = reviews.find((r) => r.week === week);
  const [wins, setWins] = useState(existing?.wins ?? '');
  const [lessons, setLessons] = useState(existing?.lessons ?? '');
  const [toCal, setToCal] = useState(true);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!sprint || week === 0) {
    return (
      <div className="th-stack">
        <Mayor>The weekly review scores your week and plans the next one. It starts once your sprint is running, and you can plan week 1 in the Sprint tab already.</Mayor>
        <button className="ct-cta" onClick={() => goTo('sprint')}>🏁 {sprint ? 'See my sprint' : 'Start a sprint'}</button>
      </div>
    );
  }

  const s = weekScore(actions, week);
  const next = week + 1;
  const sprintGoals = sprint.goalIds.map((id) => goals.find((g) => g.id === id)).filter(Boolean) as Goal[];
  const leftover = actions.filter((a) => a.week === week && !a.done);
  const nextActions = actions.filter((a) => a.week === next);
  const scheduled = nextActions.filter((a) => a.when);

  const finish = async () => {
    setSaving(true);
    setErr(null);
    try {
      await api.saveReview(sprint.id, week, { wins, lessons });
      if (toCal && !existing) {
        for (const a of scheduled) {
          const st = new Date(a.when!);
          await api.addEvent({ title: `★ ${a.title}`, start: st.toISOString(), end: new Date(st.getTime() + 60 * 6e4).toISOString() });
        }
      }
      await reload();
      setDone(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  if (done) {
    return (
      <div className="ct-done">
        <div className="ct-done-burst">{s.pct !== null && s.pct >= 85 ? '🏆✨🏆' : '✨📋✨'}</div>
        <h4>Week {week} reviewed!</h4>
        <p>{s.pct !== null && s.pct >= 85 ? 'A winning week. Look at you!' : 'Every week you review is a week you learn from.'}</p>
        <p className="ct-muted">{nextActions.length} actions lined up for week {next}{toCal && scheduled.length ? `, ${scheduled.length} in your calendar` : ''}.</p>
        <button className="ct-btn" onClick={() => goTo('sprint')}>See my sprint</button>
      </div>
    );
  }

  const talk = [
    `Week ${week} of 12 is wrapping up. Tick off anything you did and forgot to mark.`,
    'What went well, and what would you change? Two lines is plenty.',
    week >= 12 ? 'That was the last week of this sprint! Next, start a new one from the Sprint tab.' : `Now line up week ${next}. Carry over anything that still matters, then add new actions.`,
    'Give the important ones a slot. A plan with times is a plan you’ll actually do.',
  ];

  return (
    <div className="ct-ritual">
      <div className="ct-steps">
        {['Score', 'Reflect', 'Next week', 'Calendar'].map((l, i) => (
          <button key={l} className={`ct-step ${i === step ? 'is-on' : ''} ${i < step ? 'is-past' : ''}`} onClick={() => setStep(i)}>
            {i < step ? '♥' : i + 1} <span>{l}</span>
          </button>
        ))}
      </div>
      <Mayor>{talk[step]}</Mayor>

      {step === 0 && (
        <>
          <div className="ct-card th-score">
            <div className="ct-card-title">This week</div>
            <div className={`th-pct ${s.pct !== null && s.pct >= 85 ? 'is-win' : ''}`}>{s.pct === null ? '–' : `${s.pct}%`}<small>{s.done}/{s.total}</small></div>
          </div>
          {sprintGoals.map((g) => <ActionList key={g.id} sprint={sprint} week={week} goal={g} actions={actions} reload={reload} />)}
          {actions.some((a) => a.week === week && a.goalId === null) && <ActionList sprint={sprint} week={week} goal={null} actions={actions} reload={reload} />}
        </>
      )}

      {step === 1 && (
        <div className="ct-card">
          <label className="th-label">🌟 Wins (big or tiny)</label>
          <textarea className="ct-input th-area" rows={3} value={wins} onChange={(e) => setWins(e.target.value)} />
          <label className="th-label">🔧 What I’d change next week</label>
          <textarea className="ct-input th-area" rows={3} value={lessons} onChange={(e) => setLessons(e.target.value)} />
        </div>
      )}

      {step === 2 && (week >= 12 ? (
        <button className="ct-cta" onClick={() => goTo('sprint')}>🏁 Plan my next sprint</button>
      ) : (
        <>
          {leftover.length > 0 && (
            <div className="ct-card">
              <div className="ct-card-title">Carry over?</div>
              <div className="ct-suggest">
                {leftover.map((a) => {
                  const moved = nextActions.some((n) => n.title === a.title);
                  return (
                    <button key={a.id} className={`ct-chipbtn ${moved ? 'is-on' : ''}`} disabled={moved}
                      onClick={async () => { await api.createAction({ sprintId: sprint.id, week: next, goalId: a.goalId, title: a.title }); await reload(); }}>
                      {moved ? '♥' : '＋'} {a.title}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {sprintGoals.map((g) => <ActionList key={g.id} sprint={sprint} week={next} goal={g} actions={actions} reload={reload} />)}
          <ActionList sprint={sprint} week={next} goal={null} actions={actions} reload={reload} />
        </>
      ))}

      {step === 3 && (
        <>
          {week < 12 && nextActions.length > 0 ? (
            <>
              {sprintGoals.map((g) => <ActionList key={g.id} sprint={sprint} week={next} goal={g} actions={actions} reload={reload} allowWhen />)}
              {nextActions.some((a) => a.goalId === null) && <ActionList sprint={sprint} week={next} goal={null} actions={actions} reload={reload} allowWhen />}
            </>
          ) : (
            <p className="ct-muted">No actions for next week yet.</p>
          )}
          {scheduled.length > 0 && !existing && (
            <label className="ct-toggle">
              <input type="checkbox" checked={toCal} onChange={(e) => setToCal(e.target.checked)} /> Add {scheduled.length} to my iCloud (Home) calendar
            </label>
          )}
        </>
      )}

      {err && <p className="ct-error">⚠ {err}</p>}
      <div className="ct-row ct-nav">
        {step > 0 && <button className="ct-link" onClick={() => setStep(step - 1)}>‹ Back</button>}
        <span style={{ flex: 1 }} />
        {step < 3 ? (
          <button className="ct-btn" onClick={() => setStep(step + 1)}>Next ›</button>
        ) : (
          <button className="ct-btn ct-btn-big" onClick={finish} disabled={saving}>{saving ? 'Saving…' : 'Finish my review ✨'}</button>
        )}
      </div>
    </div>
  );
}
