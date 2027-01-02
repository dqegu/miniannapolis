/**
 * 🎯 Body and goals: weigh-ins (typed or from Garmin) with a smoothed trend, cut / bulk / maintain phases,
 * and daily targets for calories, protein, fibre, fat and carbs. Calories start from a formula and, once there's
 * enough data, come from what Anna actually eats versus how her weight trend moves.
 */
import { ACTIVITY, type BodyProfile, type BodyState, type DietPhase, type Macros, type PhaseKind, type Targets, type WeightPoint } from '@ma/shared';
import { db } from './db.ts';
import './kitchen.ts';
import { localDate } from './plans.ts';
import { getDoc, setDoc } from './townhall.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS weight_log (
    date   TEXT PRIMARY KEY,
    kg     REAL NOT NULL,
    source TEXT NOT NULL DEFAULT 'you',
    at     TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE TABLE IF NOT EXISTS diet_phase (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    kind         TEXT NOT NULL,
    start        TEXT NOT NULL,
    weeks        INTEGER NOT NULL,
    rate_pct     REAL NOT NULL,
    start_weight REAL,
    ended_at     TEXT,
    created_at   TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE TABLE IF NOT EXISTS diary_day (
    date     TEXT PRIMARY KEY,
    complete INTEGER
  );
`);

const all = <T>(sql: string, ...p: Array<string | number | null>) => db.prepare(sql).all(...p) as T[];
const one = <T>(sql: string, ...p: Array<string | number | null>) => db.prepare(sql).get(...p) as T | undefined;
const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('en-CA');
};
const daysBetween = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 864e5);
const r10 = (n: number) => Math.round(n / 10) * 10;
const r5 = (n: number) => Math.round(n / 5) * 5;

/** Energy in a kilo of body weight change (fat plus a little lean tissue and water). */
const KCAL_PER_KG = 7700;

// ---------------------------------------------------------------- profile

const DEFAULT_PROFILE: BodyProfile = { sex: null, birthDate: null, heightCm: null, activity: 'moderate', bodyFat: null, custom: {} };
export const getBodyProfile = (): BodyProfile => ({ ...DEFAULT_PROFILE, ...getDoc<Partial<BodyProfile>>('body_profile', {}) });

export function saveBodyProfile(p: Record<string, unknown>) {
  const c = getBodyProfile();
  const num = (v: unknown, lo: number, hi: number) => (v === null || v === '' ? null : Number.isFinite(Number(v)) ? Math.min(hi, Math.max(lo, Number(v))) : undefined);
  const next: BodyProfile = {
    sex: p.sex === 'female' || p.sex === 'male' ? p.sex : p.sex === null ? null : c.sex,
    birthDate: isDate(p.birthDate) ? p.birthDate : p.birthDate === null ? null : c.birthDate,
    heightCm: p.heightCm !== undefined ? num(p.heightCm, 120, 230) ?? c.heightCm : c.heightCm,
    activity: typeof p.activity === 'string' && p.activity in ACTIVITY ? (p.activity as BodyProfile['activity']) : c.activity,
    bodyFat: p.bodyFat !== undefined ? (num(p.bodyFat, 5, 60) === undefined ? c.bodyFat : num(p.bodyFat, 5, 60)!) : c.bodyFat,
    custom: c.custom,
  };
  // Your own targets: a number sets it, null goes back to MA's suggestion.
  if (p.custom && typeof p.custom === 'object') {
    const custom = { ...c.custom } as Partial<Macros>;
    for (const k of ['kcal', 'protein', 'carbs', 'fat', 'fibre'] as Array<keyof Macros>) {
      const v = (p.custom as Record<string, unknown>)[k];
      if (v === null || v === '') delete custom[k];
      else if (v !== undefined && Number(v) > 0) custom[k] = Math.round(Number(v));
    }
    next.custom = custom;
  }
  setDoc('body_profile', next);
  return next;
}

// ---------------------------------------------------------------- weight

interface WeightRow { date: string; kg: number; source: 'you' | 'garmin' }

export function addWeight(date: string, kg: unknown, source: 'you' | 'garmin' = 'you') {
  if (!isDate(date)) throw new Error('Pick a date');
  const w = Number(kg);
  if (!(w >= 25 && w <= 300)) throw new Error('That weight looks off: use kilograms');
  if (source === 'garmin') {
    // Never overwrite a weigh-in you typed yourself.
    db.prepare(`INSERT INTO weight_log (date, kg, source) VALUES (?, ?, 'garmin') ON CONFLICT(date) DO UPDATE SET kg = excluded.kg WHERE weight_log.source = 'garmin'`).run(date, Math.round(w * 100) / 100);
  } else {
    db.prepare(`INSERT INTO weight_log (date, kg, source) VALUES (?, ?, 'you') ON CONFLICT(date) DO UPDATE SET kg = excluded.kg, source = 'you', at = datetime('now', 'localtime')`).run(date, Math.round(w * 100) / 100);
  }
}

export function deleteWeight(date: string) {
  db.prepare('DELETE FROM weight_log WHERE date = ?').run(date);
}

/**
 * Daily trend: gaps filled in a straight line between weigh-ins, then smoothed (each day moves 10% of the way
 * to the scale), so one salty dinner or a cycle week doesn't look like fat gained.
 */
export function weightSeries(until = localDate()) {
  const rows = all<WeightRow>('SELECT date, kg, source FROM weight_log WHERE date <= ? ORDER BY date', until);
  if (!rows.length) return [] as WeightPoint[];
  const by = new Map(rows.map((r) => [r.date, r]));
  const out: WeightPoint[] = [];
  let trend: number | null = null;
  let prev = rows[0];
  let next = 1;
  for (let d = rows[0].date; d <= until; d = addDays(d, 1)) {
    const r = by.get(d);
    if (r) { prev = r; while (next < rows.length && rows[next].date <= d) next++; }
    const n = rows[next];
    const est = r ? r.kg : n ? prev.kg + ((n.kg - prev.kg) * daysBetween(prev.date, d)) / daysBetween(prev.date, n.date) : prev.kg;
    trend = trend === null ? est : trend + 0.1 * (est - trend);
    out.push({ date: d, kg: r?.kg ?? null, trend: Math.round(trend * 100) / 100, source: r?.source ?? null });
  }
  return out;
}

/** kg per day: a straight line through the weigh-ins between two dates (no lag, unlike the smoothed trend). */
function slope(from: string, to: string) {
  const pts = all<{ date: string; kg: number }>('SELECT date, kg FROM weight_log WHERE date >= ? AND date <= ? ORDER BY date', from, to)
    .map((r) => [daysBetween(from, r.date), r.kg] as const);
  if (pts.length < 5 || pts.at(-1)![0] - pts[0][0] < 10) return null;
  const n = pts.length, mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
  const sxx = pts.reduce((a, p) => a + (p[0] - mx) ** 2, 0);
  return sxx ? pts.reduce((a, p) => a + (p[0] - mx) * (p[1] - my), 0) / sxx : null;
}

// ---------------------------------------------------------------- phases

interface PhaseRow { id: number; kind: PhaseKind; start: string; weeks: number; rate_pct: number; start_weight: number | null; ended_at: string | null }
const toPhase = (r: PhaseRow): DietPhase => ({ id: r.id, kind: r.kind, start: r.start, weeks: r.weeks, ratePct: r.rate_pct, startWeight: r.start_weight, endedAt: r.ended_at });

export function currentPhase(today = localDate()): DietPhase | null {
  const r = one<PhaseRow>('SELECT * FROM diet_phase WHERE ended_at IS NULL AND start <= ? ORDER BY start DESC, id DESC LIMIT 1', today);
  return r ? toPhase(r) : null;
}

const RATE_LIMITS: Record<PhaseKind, [number, number]> = { cut: [0.25, 1.25], bulk: [0.1, 0.75], maintain: [0, 0] };

export function startPhase(p: { kind?: unknown; weeks?: unknown; ratePct?: unknown; start?: unknown }) {
  const kind = (['cut', 'bulk', 'maintain'] as PhaseKind[]).includes(p.kind as PhaseKind) ? (p.kind as PhaseKind) : null;
  if (!kind) throw new Error('Pick cut, bulk or maintain');
  const weeks = Math.max(1, Math.min(52, Math.round(Number(p.weeks) || (kind === 'cut' ? 12 : kind === 'bulk' ? 20 : 4))));
  const [lo, hi] = RATE_LIMITS[kind];
  const ratePct = kind === 'maintain' ? 0 : Math.min(hi, Math.max(lo, Number(p.ratePct) || (kind === 'cut' ? 0.75 : 0.25)));
  const start = isDate(p.start) ? p.start : localDate();
  const series = weightSeries();
  const w = series.at(-1)?.trend ?? null;
  db.prepare("UPDATE diet_phase SET ended_at = ? WHERE ended_at IS NULL").run(localDate());
  db.prepare('INSERT INTO diet_phase (kind, start, weeks, rate_pct, start_weight) VALUES (?, ?, ?, ?, ?)').run(kind, start, weeks, ratePct, w);
}

export function endPhase() {
  db.prepare("UPDATE diet_phase SET ended_at = ? WHERE ended_at IS NULL").run(localDate());
}

// ---------------------------------------------------------------- what you ate, per day

export function dayIntake(date: string) {
  return one<{ kcal: number; protein: number; carbs: number; fat: number; fibre: number; n: number }>(
    'SELECT COALESCE(SUM(kcal), 0) AS kcal, COALESCE(SUM(protein), 0) AS protein, COALESCE(SUM(carbs), 0) AS carbs, COALESCE(SUM(fat), 0) AS fat, COALESCE(SUM(fibre), 0) AS fibre, COUNT(*) AS n FROM food_log WHERE date = ?', date)!;
}

export const isComplete = (date: string) => one<{ complete: number | null }>('SELECT complete FROM diary_day WHERE date = ?', date)?.complete ?? null;
export function setComplete(date: string, complete: boolean | null) {
  if (!isDate(date)) throw new Error('Pick a date');
  db.prepare('INSERT INTO diary_day (date, complete) VALUES (?, ?) ON CONFLICT(date) DO UPDATE SET complete = excluded.complete').run(date, complete === null ? null : complete ? 1 : 0);
}

/** Days that look fully logged: ticked "done", or (unless you said otherwise) 1,000+ kcal across 3+ entries. */
function countsAsLogged(date: string) {
  const c = isComplete(date);
  if (c !== null) return c === 1;
  const t = dayIntake(date);
  return t.n >= 3 && t.kcal >= 1000;
}

// ---------------------------------------------------------------- targets

function ageOn(birth: string, on: string) {
  const b = new Date(`${birth}T12:00:00`), d = new Date(`${on}T12:00:00`);
  return d.getFullYear() - b.getFullYear() - (d < new Date(d.getFullYear(), b.getMonth(), b.getDate(), 12) ? 1 : 0);
}

export function missingForTargets(p = getBodyProfile()) {
  const m: string[] = [];
  if (!p.sex) m.push('sex');
  if (!p.birthDate) m.push('birth date');
  if (!p.heightCm) m.push('height');
  if (!one('SELECT 1 FROM weight_log LIMIT 1')) m.push('a weigh-in');
  return m;
}

/** Mifflin–St Jeor resting burn × activity. */
function formulaTdee(p: BodyProfile, kg: number, today: string) {
  if (!p.sex || !p.birthDate || !p.heightCm) return null;
  const bmr = 10 * kg + 6.25 * p.heightCm - 5 * ageOn(p.birthDate, today) + (p.sex === 'male' ? 5 : -161);
  return bmr * ACTIVITY[p.activity].factor;
}

/**
 * Your real daily burn, learned: average intake on fully logged days over the last 4 weeks, minus the energy
 * in how much the weight trend moved. Needs 10+ logged days and weigh-ins across 2+ weeks.
 */
function learnTdee(series: WeightPoint[], formula: number | null, today: string) {
  const end = addDays(today, -1);
  const firstWeigh = series.find((x) => x.kg !== null)?.date;
  if (!firstWeigh) return null;
  const start = [addDays(end, -27), firstWeigh].sort().at(-1)!;
  const span = daysBetween(start, end) + 1;
  if (span < 14) return null;
  const weighIns = series.filter((x) => x.kg !== null && x.date >= start && x.date <= end).length;
  if (weighIns < 6) return null;
  const logged: number[] = [];
  for (let d = start; d <= end; d = addDays(d, 1)) if (countsAsLogged(d)) logged.push(dayIntake(d).kcal);
  if (logged.length < 10) return null;
  const avgIntake = logged.reduce((a, b) => a + b, 0) / logged.length;
  const perDay = slope(start, end);
  if (perDay === null) return null;
  let tdee = avgIntake - perDay * KCAL_PER_KG;
  // Keep it sensible while there's still little data.
  if (formula) tdee = Math.min(formula * 1.3, Math.max(formula * 0.7, tdee));
  return { tdee: r10(tdee), days: logged.length, avgIntake: r10(avgIntake) };
}

function compute(today = localDate()) {
  const p = getBodyProfile();
  const series = weightSeries(today);
  const kg = series.at(-1)?.trend ?? null;
  const formula = kg ? formulaTdee(p, kg, today) : null;
  const learned = learnTdee(series, formula, today);
  const phase = currentPhase(today);
  let targets: Targets | null = null;
  const tdee = learned?.tdee ?? (formula ? r10(formula) : null);
  if (kg && tdee) {
    const kind = phase?.kind ?? 'maintain';
    const shift = ((phase?.ratePct ?? 0) / 100) * kg * KCAL_PER_KG / 7;
    const floor = p.sex === 'male' ? 1500 : 1200;
    let kcal = r10(Math.max(floor, kind === 'cut' ? tdee - shift : kind === 'bulk' ? tdee + shift : tdee));
    // Protein for muscle: more while cutting. With a body-fat %, it's per kg of lean mass instead.
    const lean = p.bodyFat ? kg * (1 - p.bodyFat / 100) : null;
    let protein = r5(lean ? lean * (kind === 'cut' ? 2.7 : 2.3) : kg * (kind === 'cut' ? 2.2 : 2.0));
    let fat = r5(Math.max(0.7 * kg, (0.25 * kcal) / 9));
    let fibre = Math.min(45, Math.max(30, Math.round((14 * kcal) / 1000)));
    const c = p.custom;
    if (c.kcal) kcal = c.kcal;
    if (c.protein) protein = c.protein;
    if (c.fat) fat = c.fat;
    if (c.fibre) fibre = c.fibre;
    const carbs = c.carbs ?? r5(Math.max(0, (kcal - protein * 4 - fat * 9) / 4));
    targets = { kcal, protein, carbs, fat, fibre, tdee, tdeeFrom: learned ? 'learned' : 'formula', custom: Object.keys(c) as Array<keyof Macros> };
  }
  return { p, series, kg, formula, learned, phase, targets };
}

export function targetsFor(date = localDate()): Targets | null {
  return compute(date).targets;
}

// ---------------------------------------------------------------- the Goals tab

export function bodyState(): BodyState {
  const today = localDate();
  const { p, series, kg, formula, learned, phase, targets } = compute(today);
  const recent = series.slice(-120);
  const perDay = slope(addDays(today, -20), today);
  const weeklyChange = perDay === null ? null : Math.round(perDay * 7 * 100) / 100;
  const phaseWeek = phase ? Math.floor(daysBetween(phase.start, today) / 7) + 1 : null;
  const missing = missingForTargets(p);
  const advice: string[] = [];
  if (missing.length) advice.push(`Add your ${missing.join(', ')} below and I’ll set your targets.`);
  else if (series.filter((x) => x.kg !== null && x.date >= addDays(today, -13)).length < 4) advice.push('Weigh in most mornings (after the loo, before eating). I go by the smoothed trend, so daily ups and downs don’t matter.');
  if (phase && kg && weeklyChange !== null && phase.kind !== 'maintain') {
    const want = ((phase.ratePct / 100) * kg) * (phase.kind === 'cut' ? -1 : 1);
    const pct = Math.abs((weeklyChange / kg) * 100).toFixed(2);
    const sign = (n: number) => `${n > 0 ? '+' : ''}${n.toFixed(2)}`;
    if (phaseWeek !== null && phaseWeek <= 2) advice.push(`Early days: the trend still reflects how you ate before this ${phase.kind}. Give it 2–3 weeks on your new targets before judging the rate (plan: ${sign(want)} kg a week).`);
    else if (phase.kind === 'cut' && weeklyChange < want * 1.4) advice.push(`Losing ${Math.abs(weeklyChange).toFixed(2)} kg a week (${pct}%), faster than planned. Over ~1% a week makes keeping muscle harder, so don’t eat under your target.`);
    else if (phase.kind === 'cut' && weeklyChange > want * 0.4) advice.push(`The trend has barely moved in two weeks. Log every bite for a week (oils and drinks count); if it’s still flat I’ll lower your calories as I learn your real burn.`);
    else if (phase.kind === 'bulk' && weeklyChange > want * 1.6) advice.push(`Gaining ${weeklyChange.toFixed(2)} kg a week, faster than a lean bulk needs: extra speed is mostly fat. Stay at your target rather than above it.`);
    else if (phase.kind === 'bulk' && weeklyChange < want * 0.3) advice.push(`Your weight isn’t going up yet. Muscle needs a small surplus: hit your calories, and add a snack if it stays flat.`);
    else if (Math.abs(weeklyChange) < Math.abs(want) * 0.75) advice.push(`A little slower than planned: ${sign(weeklyChange)} kg a week against ${sign(want)}. That’s fine. Keep logging every day and I’ll fine-tune your calories as I learn your real burn.`);
    else advice.push(`On track: ${sign(weeklyChange)} kg a week against a plan of ${sign(want)}.`);
  }
  if (phase && phaseWeek && phaseWeek > phase.weeks) {
    advice.push(phase.kind === 'cut'
      ? `Your ${phase.weeks}-week cut is done 🎉 Next: 1–2 weeks at maintenance so hunger and training settle, then a lean bulk.`
      : phase.kind === 'bulk'
        ? `Your ${phase.weeks}-week bulk is done. A few weeks at maintenance, then decide: keep building or a short cut.`
        : 'Maintenance phase done. Ready for a cut or a bulk?');
  }
  if (!learned && targets) advice.push('Calories come from a formula for now. After 2+ weeks of logging and weighing in, I’ll learn your real burn and adjust.');
  const phases = all<PhaseRow>('SELECT * FROM diet_phase ORDER BY start DESC, id DESC LIMIT 12').map(toPhase);
  return {
    profile: p, missing, phase, phaseWeek, phases, weights: recent, trend: kg, weeklyChange,
    formulaTdee: formula ? r10(formula) : null, learned, targets, advice,
  };
}

/** For XP: days fully logged, protein targets hit, weigh-ins and finished phases. */
export function bodyActivity() {
  const t = targetsFor();
  const days = all<{ date: string; kcal: number; protein: number; n: number }>('SELECT date, SUM(kcal) AS kcal, SUM(protein) AS protein, COUNT(*) AS n FROM food_log GROUP BY date');
  const logged = days.filter((d) => countsAsLogged(d.date));
  const proteinDays = t ? logged.filter((d) => d.protein >= t.protein * 0.95) : [];
  const weighIns = all<{ date: string; at: string }>("SELECT date, at FROM weight_log WHERE source = 'you'");
  const today = localDate();
  const phasesDone = all<PhaseRow>('SELECT * FROM diet_phase').filter((p) => daysBetween(p.start, p.ended_at ?? today) >= p.weeks * 7);
  return { logged, proteinDays, weighIns, phasesDone: phasesDone.map(toPhase) };
}
