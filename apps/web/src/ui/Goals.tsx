import { useCallback, useEffect, useState } from 'react';
import { ACTIVITY } from '@ma/shared';
import type { Activity, BodyProfile, BodyState, Macros, PhaseKind, WeightPoint } from '@ma/shared';
import * as api from './api';

const today = () => new Date().toLocaleDateString('en-CA');
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('en-CA');
};
const dm = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const PHASE: Record<PhaseKind, { name: string; emoji: string }> = {
  cut: { name: 'Cut', emoji: '✂️' },
  bulk: { name: 'Lean bulk', emoji: '💪' },
  maintain: { name: 'Maintenance', emoji: '⚖️' },
};
const RATES: Record<PhaseKind, Array<[number, string]>> = {
  cut: [[0.5, 'Gentle: easiest to keep muscle'], [0.75, 'Steady (recommended)'], [1, 'Fast: harder, more muscle at risk']],
  bulk: [[0.25, 'Lean (recommended): mostly muscle'], [0.5, 'Faster: more fat comes with it']],
  maintain: [[0, 'Hold your weight']],
};
const WEEKS: Record<PhaseKind, number> = { cut: 12, bulk: 20, maintain: 2 };

export function Goals() {
  const [s, setS] = useState<BodyState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setS(await api.getBody());
      setErr(null);
    } catch (e) {
      setErr(errMsg(e));
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  const act = async (fn: () => Promise<unknown>) => {
    try {
      setErr(null);
      await fn();
      await reload();
      api.progressChanged();
    } catch (e) {
      setErr(errMsg(e));
    }
  };
  if (!s) return err ? <p className="ct-error">⚠ {err}</p> : <p className="ct-muted">Getting the scales out…</p>;
  const needsProfile = s.missing.length > 0;
  return (
    <>
      {err && <p className="ct-error">⚠ {err}</p>}
      {needsProfile && (
        <div className="ct-card">
          <div className="ct-card-title">👋 First, a few numbers</div>
          <p className="ct-muted"><small>MA needs {s.missing.join(', ')} to work out your targets. They stay on your Mac.</small></p>
          <ProfileForm p={s.profile} act={act} />
        </div>
      )}
      <PhaseCard s={s} act={act} />
      {s.targets && <TargetsCard s={s} act={act} />}
      <WeightCard s={s} act={act} />
      {!needsProfile && (
        <details className="ct-card goal-details">
          <summary className="ct-card-title">⚙️ Your details</summary>
          <ProfileForm p={s.profile} act={act} />
        </details>
      )}
    </>
  );
}

// ---------------------------------------------------------------- profile

function ProfileForm({ p, act }: { p: BodyProfile; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [sex, setSex] = useState(p.sex ?? '');
  const [birth, setBirth] = useState(p.birthDate ?? '');
  const [height, setHeight] = useState(p.heightCm ? String(p.heightCm) : '');
  const [activity, setActivity] = useState<Activity>(p.activity);
  const [bf, setBf] = useState(p.bodyFat ? String(p.bodyFat) : '');
  return (
    <div className="goal-form">
      <label className="kit-field">Body
        <select className="ct-input" value={sex} onChange={(e) => setSex(e.target.value)}>
          <option value="">Pick…</option>
          <option value="female">Female</option>
          <option value="male">Male</option>
        </select>
      </label>
      <label className="kit-field">Born <input className="ct-input" type="date" value={birth} onChange={(e) => setBirth(e.target.value)} /></label>
      <label className="kit-field">Height cm <input className="ct-input gym-num" inputMode="numeric" value={height} onChange={(e) => setHeight(e.target.value)} /></label>
      <label className="kit-field">Body fat % <input className="ct-input gym-num" inputMode="decimal" placeholder="optional" value={bf} onChange={(e) => setBf(e.target.value)} /></label>
      <div className="goal-activity">
        {(Object.keys(ACTIVITY) as Activity[]).map((a) => (
          <button key={a} className={`goal-choice ${activity === a ? 'is-on' : ''}`} onClick={() => setActivity(a)}>
            <b>{ACTIVITY[a].name}</b><small>{ACTIVITY[a].how}</small>
          </button>
        ))}
      </div>
      <p className="ct-muted"><small>Activity is only a first guess. After 2–3 weeks of weigh-ins and logging, MA learns what you really burn and stops relying on it.</small></p>
      <button className="ct-btn" onClick={() => act(() => api.saveBodyProfile({
        sex: sex === 'female' || sex === 'male' ? sex : null,
        birthDate: birth || null,
        heightCm: height ? Number(height) : null,
        activity,
        bodyFat: bf ? Number(bf) : null,
      }))}>Save</button>
    </div>
  );
}

// ---------------------------------------------------------------- phase

function PhaseCard({ s, act }: { s: BodyState; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [starting, setStarting] = useState(false);
  const ph = s.phase;
  const end = ph ? addDays(ph.start, ph.weeks * 7) : null;
  return (
    <div className="ct-card goal-phase">
      {ph ? (
        <>
          <div className="goal-phase-head">
            <span className="goal-phase-emoji">{PHASE[ph.kind].emoji}</span>
            <div>
              <strong>{PHASE[ph.kind].name}{ph.kind !== 'maintain' ? ` · ${ph.ratePct}% a week` : ''}</strong>
              <small>Week {Math.min(s.phaseWeek ?? 1, ph.weeks)} of {ph.weeks} · {dm(ph.start)} → {dm(end!)}</small>
            </div>
          </div>
          <div className="goal-progress"><span style={{ width: `${Math.min(100, (((s.phaseWeek ?? 1) - 1) / ph.weeks) * 100)}%` }} /></div>
          <div className="goal-stats">
            <Stat label="Started" value={ph.startWeight ? `${ph.startWeight} kg` : '–'} />
            <Stat label="Trend now" value={s.trend ? `${s.trend} kg` : '–'} />
            <Stat label="Per week" value={s.weeklyChange !== null ? `${s.weeklyChange > 0 ? '+' : ''}${s.weeklyChange} kg` : '–'} />
          </div>
        </>
      ) : (
        <>
          <div className="ct-card-title">🎯 Your phase</div>
          <p className="ct-muted"><small>No phase running, so targets are set to hold your weight. Start a cut or a bulk and MA sets calories to match.</small></p>
        </>
      )}
      {s.advice.length > 0 && (
        <div className="speech th-talk goal-advice">
          <div className="speech-avatar" aria-hidden>👩🏾‍🍳</div>
          <div>
            <div className="speech-name">Chef Anna</div>
            {s.advice.map((a) => <div key={a} className="speech-text">{a}</div>)}
          </div>
        </div>
      )}
      <div className="ct-row">
        <button className="ct-chipbtn" onClick={() => setStarting(!starting)}>{starting ? 'Cancel' : ph ? 'Start the next phase' : '＋ Start a phase'}</button>
        {ph && <button className="ct-link gym-danger" onClick={() => { if (confirm(`End the ${PHASE[ph.kind].name.toLowerCase()} now?`)) act(api.endPhase); }}>End phase</button>}
      </div>
      {starting && <StartPhase last={ph?.kind ?? null} act={async (fn) => { await act(fn); setStarting(false); }} />}
      {s.phases.length > 0 && (
        <details className="goal-history">
          <summary><small>Past phases</small></summary>
          <ul>{s.phases.map((p) => <li key={p.id}><small>{PHASE[p.kind].emoji} {PHASE[p.kind].name} · {dm(p.start)} → {p.endedAt ? dm(p.endedAt) : 'now'} · {p.weeks} wk{p.kind !== 'maintain' ? ` at ${p.ratePct}%` : ''}</small></li>)}</ul>
        </details>
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return <div className="goal-stat"><small>{label}</small><b>{value}</b></div>;
}

function StartPhase({ last, act }: { last: PhaseKind | null; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [kind, setKind] = useState<PhaseKind>(last === 'cut' ? 'maintain' : last === 'maintain' ? 'bulk' : 'cut');
  const [weeks, setWeeks] = useState(String(WEEKS[kind]));
  const [rate, setRate] = useState(RATES[kind].length > 1 ? RATES[kind][kind === 'cut' ? 1 : 0][0] : RATES[kind][0][0]);
  const [start, setStart] = useState(today());
  const pick = (k: PhaseKind) => {
    setKind(k);
    setWeeks(String(WEEKS[k]));
    setRate(RATES[k][k === 'cut' ? 1 : 0][0]);
  };
  const why: Record<PhaseKind, string> = {
    cut: 'Lose fat, keep muscle. 8–12 weeks is the sweet spot; longer and hunger, energy and gym strength suffer. Keep protein high and keep lifting heavy.',
    maintain: 'Recommended for 1–2 weeks between a cut and a bulk: eat at your new maintenance so hunger and hormones settle before you start gaining.',
    bulk: 'Build muscle. A lean bulk usually runs 16–24 weeks: muscle comes slowly, so long and gentle beats short and fast. Stop if you’re gaining much faster than planned.',
  };
  return (
    <div className="goal-start">
      <div className="goal-activity">
        {(Object.keys(PHASE) as PhaseKind[]).map((k) => (
          <button key={k} className={`goal-choice ${kind === k ? 'is-on' : ''}`} onClick={() => pick(k)}>
            <b>{PHASE[k].emoji} {PHASE[k].name}</b>
          </button>
        ))}
      </div>
      <p className="ct-muted"><small>{why[kind]}</small></p>
      {kind !== 'maintain' && (
        <div className="goal-activity">
          {RATES[kind].map(([r, l]) => (
            <button key={r} className={`goal-choice ${rate === r ? 'is-on' : ''}`} onClick={() => setRate(r)}>
              <b>{r}% a week</b><small>{l}</small>
            </button>
          ))}
        </div>
      )}
      <div className="ct-row">
        <label className="kit-field">Weeks <input className="ct-input gym-num" inputMode="numeric" value={weeks} onChange={(e) => setWeeks(e.target.value)} /></label>
        <label className="kit-field">Starting <input className="ct-input" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></label>
      </div>
      <button className="ct-btn" onClick={() => act(() => api.startPhase({ kind, weeks: Number(weeks) || WEEKS[kind], ratePct: kind === 'maintain' ? 0 : rate, start }))}>Start {PHASE[kind].name.toLowerCase()}</button>
    </div>
  );
}

// ---------------------------------------------------------------- targets

const TARGET_ROWS: Array<{ k: keyof Macros; label: string; unit: string; why: (s: BodyState) => string }> = [
  {
    k: 'kcal', label: 'Calories', unit: 'kcal',
    why: (s) => {
      const t = s.targets!;
      const from = t.tdeeFrom === 'learned' ? 'learned from your weigh-ins and diary' : 'estimated from your details (MA will learn the real number)';
      const ph = s.phase;
      const gap = Math.round(Math.abs(t.tdee - t.kcal));
      return `You burn about ${t.tdee} a day, ${from}. ${!ph || ph.kind === 'maintain' ? 'This holds your weight.' : `${ph.kind === 'cut' ? 'Minus' : 'Plus'} ${gap} for ${ph.ratePct}% a week.`}`;
    },
  },
  { k: 'protein', label: 'Protein', unit: 'g', why: (s) => s.phase?.kind === 'cut' ? 'High while cutting, so your body keeps muscle and burns fat instead. Hit this every day: it matters most.' : 'Enough to build and repair muscle. The most important number for growth: hit this every day.' },
  { k: 'fibre', label: 'Fibre', unit: 'g', why: () => 'The UK guideline is 30 g. More keeps you full on a cut, which helps a lot.' },
  { k: 'fat', label: 'Fat', unit: 'g', why: () => 'A floor for hormones and energy: try not to go much under it.' },
  { k: 'carbs', label: 'Carbs', unit: 'g', why: () => 'Whatever calories are left: fuel for training. Fine to swap some for fat if you prefer.' },
];

function TargetsCard({ s, act }: { s: BodyState; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const t = s.targets!;
  const [editing, setEditing] = useState<keyof Macros | null>(null);
  const [v, setV] = useState('');
  return (
    <div className="ct-card">
      <div className="ct-card-title">📐 Daily targets</div>
      <ul className="goal-targets">
        {TARGET_ROWS.map((r) => {
          const custom = t.custom.includes(r.k);
          return (
            <li key={r.k}>
              <div className="goal-target-top">
                <b>{r.label}</b>
                <span className="goal-target-num">{t[r.k]} {r.unit}{custom && <small> (yours)</small>}</span>
                <button className="ct-link" onClick={() => { setEditing(editing === r.k ? null : r.k); setV(String(t[r.k])); }}>{editing === r.k ? 'Cancel' : 'Change'}</button>
              </div>
              <small className="ct-muted">{r.why(s)}</small>
              {editing === r.k && (
                <form className="ct-row" onSubmit={(e) => { e.preventDefault(); act(async () => { await api.saveBodyProfile({ custom: { [r.k]: Number(v) || null } }); setEditing(null); }); }}>
                  <input className="ct-input gym-num" inputMode="numeric" value={v} onChange={(e) => setV(e.target.value)} />
                  <button className="ct-chipbtn">Use mine</button>
                  {custom && <button type="button" className="ct-link" onClick={() => act(async () => { await api.saveBodyProfile({ custom: { [r.k]: null } }); setEditing(null); })}>Back to MA’s</button>}
                </form>
              )}
            </li>
          );
        })}
      </ul>
      <div className="goal-burn">
        <div><small>Formula guess</small><b>{s.formulaTdee ?? '–'}</b></div>
        <div className={t.tdeeFrom === 'learned' ? 'is-on' : ''}><small>Learned from you</small><b>{s.learned ? s.learned.tdee : '–'}</b></div>
      </div>
      <p className="ct-muted"><small>
        {s.learned
          ? `From ${s.learned.days} logged days averaging ${s.learned.avgIntake} kcal, and how your weight moved. Updates as you go, so targets follow your real burn.`
          : 'MA learns your real burn after 2 weeks with 6+ weigh-ins and 10 logged days. Until then it uses the formula, which can be off by a few hundred.'}
      </small></p>
    </div>
  );
}

// ---------------------------------------------------------------- weight

function WeightCard({ s, act }: { s: BodyState; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [kg, setKg] = useState('');
  const [date, setDate] = useState(today());
  const logged = s.weights.filter((w) => w.kg !== null);
  return (
    <div className="ct-card">
      <div className="ct-card-title">⚖️ Weight</div>
      <form className="ct-row" onSubmit={(e) => { e.preventDefault(); act(async () => { await api.logWeight(date, Number(kg)); setKg(''); }); }}>
        <input className="ct-input gym-num" inputMode="decimal" placeholder="kg" value={kg} onChange={(e) => setKg(e.target.value)} aria-label="Weight in kg" />
        <input className="ct-input" type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
        <button className="ct-chipbtn" disabled={!Number(kg)}>Weigh in</button>
      </form>
      {logged.length >= 2 ? <WeightChart points={s.weights} /> : <p className="ct-muted"><small>Weigh in most mornings. Garmin scale weigh-ins come in by themselves when the Gym syncs.</small></p>}
      {logged.length > 0 && (
        <details className="goal-history">
          <summary><small>All weigh-ins ({logged.length})</small></summary>
          <ul>
            {[...logged].reverse().slice(0, 60).map((w) => (
              <li key={w.date}>
                <small>{dm(w.date)} · <b>{w.kg} kg</b>{w.source === 'garmin' ? ' · Garmin' : ''}</small>
                <button className="ct-del" aria-label="Delete weigh-in" onClick={() => act(() => api.deleteWeight(w.date))}>✕</button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Daily weigh-ins as dots, the smoothed trend as a line: the trend is the one to watch. */
function WeightChart({ points }: { points: WeightPoint[] }) {
  const pts = points.slice(-120);
  const vals = pts.flatMap((p) => [p.kg, p.trend]).filter((v): v is number => v !== null);
  const lo = Math.floor(Math.min(...vals) - 0.5);
  const hi = Math.ceil(Math.max(...vals) + 0.5);
  const W = 320;
  const H = 140;
  const pad = { l: 30, r: 8, t: 8, b: 18 };
  const x = (i: number) => pad.l + (i / Math.max(1, pts.length - 1)) * (W - pad.l - pad.r);
  const y = (v: number) => pad.t + ((hi - v) / (hi - lo || 1)) * (H - pad.t - pad.b);
  const trend = pts.map((p, i) => (p.trend === null ? null : `${x(i).toFixed(1)},${y(p.trend).toFixed(1)}`)).filter(Boolean).join(' ');
  const ticks = [lo, (lo + hi) / 2, hi];
  return (
    <svg className="goal-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Weight and trend">
      {ticks.map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="goal-grid" />
          <text x={pad.l - 4} y={y(t) + 3} textAnchor="end" className="goal-axis">{Math.round(t * 10) / 10}</text>
        </g>
      ))}
      <text x={pad.l} y={H - 4} className="goal-axis">{dm(pts[0].date)}</text>
      <text x={W - pad.r} y={H - 4} textAnchor="end" className="goal-axis">{dm(pts[pts.length - 1].date)}</text>
      {pts.map((p, i) => p.kg !== null && <circle key={p.date} cx={x(i)} cy={y(p.kg)} r={2.4} className={`goal-dot ${p.source === 'garmin' ? 'is-garmin' : ''}`} />)}
      <polyline points={trend} className="goal-trend" />
    </svg>
  );
}
