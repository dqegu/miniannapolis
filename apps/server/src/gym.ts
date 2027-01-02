/** 🏋️ The Gym: saved workouts, set logging, progressive-overload alerts, weekly streaks and Garmin sync. */
import { spawn } from 'node:child_process';
import { existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  Exercise, ExerciseKind, GarminDay, GarminStatus, GymSettings, GymState, OverloadHint, SetEntry, SetValues,
  TemplateExercise, Workout, WorkoutExercise, WorkoutTemplate,
} from '@ma/shared';
import { addWeight } from './body.ts';
import { db, DB_PATH } from './db.ts';
import { localDate } from './plans.ts';
import { getDoc, setDoc } from './townhall.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS exercise (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    name       TEXT NOT NULL UNIQUE COLLATE NOCASE,
    kind       TEXT NOT NULL DEFAULT 'weight',
    increment  REAL NOT NULL DEFAULT 2.5,
    garmin_key TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS workout_template (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    name     TEXT NOT NULL,
    position REAL NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS template_exercise (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    template_id INTEGER NOT NULL,
    exercise_id INTEGER NOT NULL,
    sets        INTEGER NOT NULL DEFAULT 3,
    reps        INTEGER NOT NULL DEFAULT 10,
    position    REAL NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS workout (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    date        TEXT NOT NULL,
    name        TEXT NOT NULL,
    template_id INTEGER,
    source      TEXT NOT NULL DEFAULT 'manual',
    garmin_id   INTEGER UNIQUE,
    type        TEXT NOT NULL DEFAULT 'strength_training',
    started_at  TEXT,
    finished_at TEXT,
    duration_s  REAL,
    distance_m  REAL,
    calories    REAL,
    avg_hr      REAL,
    notes       TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX IF NOT EXISTS workout_date ON workout (date);
  CREATE TABLE IF NOT EXISTS exercise_set (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    workout_id  INTEGER NOT NULL,
    exercise_id INTEGER NOT NULL,
    position    REAL NOT NULL DEFAULT 0,
    reps        INTEGER,
    weight      REAL,
    seconds     INTEGER,
    done        INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX IF NOT EXISTS set_workout ON exercise_set (workout_id);
  CREATE INDEX IF NOT EXISTS set_exercise ON exercise_set (exercise_id);
  CREATE TABLE IF NOT EXISTS garmin_day (
    date         TEXT PRIMARY KEY,
    steps        INTEGER,
    step_goal    INTEGER,
    resting_hr   INTEGER,
    active_kcal  INTEGER,
    body_battery INTEGER,
    sleep_s      INTEGER,
    sleep_score  INTEGER,
    hrv          INTEGER,
    hrv_status   TEXT,
    synced_at    TEXT NOT NULL
  );
`);
// Added for the Garden's wake-up habit.
try { db.exec('ALTER TABLE garmin_day ADD COLUMN wake_at TEXT'); } catch { /* already there */ }

// A starter list, so the exercise picker isn't empty on day one. Garmin and you can add more.
const STARTER: Array<[string, ExerciseKind]> = [
  ['Back squat', 'weight'], ['Romanian deadlift', 'weight'], ['Deadlift', 'weight'], ['Hip thrust', 'weight'], ['Leg press', 'weight'],
  ['Bulgarian split squat', 'weight'], ['Walking lunges', 'weight'], ['Leg curl', 'weight'], ['Leg extension', 'weight'], ['Calf raise', 'weight'],
  ['Bench press', 'weight'], ['Dumbbell shoulder press', 'weight'], ['Lat pulldown', 'weight'], ['Seated cable row', 'weight'], ['Dumbbell row', 'weight'],
  ['Bicep curl', 'weight'], ['Tricep pushdown', 'weight'], ['Lateral raise', 'weight'], ['Cable kickback', 'weight'], ['Hip abduction', 'weight'],
  ['Pull-up', 'reps'], ['Push-up', 'reps'], ['Glute bridge', 'reps'], ['Hanging leg raise', 'reps'], ['Plank', 'time'], ['Side plank', 'time'],
];
const DEFAULT_INC: Record<ExerciseKind, number> = { weight: 2.5, reps: 1, time: 5 };
if (!getDoc<boolean>('gym_seeded', false)) {
  const ins = db.prepare('INSERT OR IGNORE INTO exercise (name, kind, increment) VALUES (?, ?, ?)');
  for (const [n, k] of STARTER) ins.run(n, k, DEFAULT_INC[k]);
  // "Move your body" in the morning routine now ticks itself when a workout is logged.
  db.prepare("UPDATE routine_item SET auto = 'workout' WHERE routine = 'morning' AND auto IS NULL AND title = 'Move your body'").run();
  setDoc('gym_seeded', true);
}

const str = (v: unknown, max: number) => String(v ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
const all = <T>(sql: string, ...a: (string | number | null)[]) => db.prepare(sql).all(...a) as T[];
const get = <T>(sql: string, ...a: (string | number | null)[]) => db.prepare(sql).get(...a) as T | undefined;
const numOrNull = (v: unknown, lo: number, hi: number) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.max(lo, Math.min(hi, n)) : null;
};
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return localDate(d);
};
const mondayOf = (date: string) => addDays(date, -((new Date(`${date}T12:00:00`).getDay() + 6) % 7));
const kg = (n: number) => `${Math.round(n * 100) / 100} kg`;

// ---------------------------------------------------------------- settings

const DEFAULTS: GymSettings = { weeklyTarget: 3, staleAfter: 4, autoSync: true };
export const getSettings = (): GymSettings => ({ ...DEFAULTS, ...getDoc<Partial<GymSettings>>('gym_settings', {}) });
export function saveSettings(p: Partial<GymSettings>): GymSettings {
  const c = getSettings();
  const next: GymSettings = {
    weeklyTarget: Math.round(numOrNull(p.weeklyTarget, 1, 7) ?? c.weeklyTarget),
    staleAfter: Math.round(numOrNull(p.staleAfter, 2, 8) ?? c.staleAfter),
    autoSync: typeof p.autoSync === 'boolean' ? p.autoSync : c.autoSync,
  };
  setDoc('gym_settings', next);
  return next;
}

// ---------------------------------------------------------------- exercises

interface ExRow { id: number; name: string; kind: ExerciseKind; increment: number; garmin_key: string | null }
const toExercise = (r: ExRow): Exercise => ({ id: r.id, name: r.name, kind: r.kind, increment: r.increment });
const isKind = (k: unknown): k is ExerciseKind => k === 'weight' || k === 'reps' || k === 'time';
export const listExercises = () => all<ExRow>('SELECT * FROM exercise ORDER BY name COLLATE NOCASE').map(toExercise);

export function createExercise(p: { name?: unknown; kind?: unknown }): Exercise {
  const name = str(p.name, 60);
  if (!name) throw new Error('Give the exercise a name');
  const existing = get<ExRow>('SELECT * FROM exercise WHERE name = ?', name);
  if (existing) return toExercise(existing);
  const kind = isKind(p.kind) ? p.kind : 'weight';
  const r = db.prepare('INSERT INTO exercise (name, kind, increment) VALUES (?, ?, ?)').run(name, kind, DEFAULT_INC[kind]);
  return toExercise(get<ExRow>('SELECT * FROM exercise WHERE id = ?', Number(r.lastInsertRowid))!);
}

export function updateExercise(id: number, p: { name?: unknown; kind?: unknown; increment?: unknown }) {
  const e = get<ExRow>('SELECT * FROM exercise WHERE id = ?', id);
  if (!e) throw new Error('That exercise has gone');
  const name = p.name === undefined ? e.name : str(p.name, 60) || e.name;
  // Renaming onto another exercise's name merges the two (handy when Garmin calls it something else).
  const twin = get<ExRow>('SELECT * FROM exercise WHERE name = ? AND id <> ?', name, id);
  if (twin) {
    db.prepare('UPDATE exercise_set SET exercise_id = ? WHERE exercise_id = ?').run(twin.id, id);
    db.prepare('UPDATE template_exercise SET exercise_id = ? WHERE exercise_id = ?').run(twin.id, id);
    if (!twin.garmin_key && e.garmin_key) db.prepare('UPDATE exercise SET garmin_key = ? WHERE id = ?').run(e.garmin_key, twin.id);
    db.prepare('DELETE FROM exercise WHERE id = ?').run(id);
    return;
  }
  const kind = isKind(p.kind) ? p.kind : e.kind;
  const inc = numOrNull(p.increment, 0.25, 50) ?? (kind !== e.kind ? DEFAULT_INC[kind] : e.increment);
  db.prepare('UPDATE exercise SET name = ?, kind = ?, increment = ? WHERE id = ?').run(name, kind, inc, id);
}

// ---------------------------------------------------------------- history & progressive overload

interface SetRow { id: number; workout_id: number; exercise_id: number; position: number; reps: number | null; weight: number | null; seconds: number | null; done: number }
interface Session { workoutId: number; date: string; sets: SetValues[] }

/** Finished sessions of an exercise, oldest first (Garmin workouts count; the one in progress doesn't). */
function sessions(exerciseId: number, before?: { date: string; id: number }): Session[] {
  const rows = all<SetRow & { date: string }>(
    `SELECT s.*, w.date FROM exercise_set s JOIN workout w ON w.id = s.workout_id
     WHERE s.exercise_id = ? AND s.done = 1 AND (w.finished_at IS NOT NULL OR w.source = 'garmin')
     ORDER BY w.date, w.id, s.position, s.id`, exerciseId);
  const out: Session[] = [];
  for (const r of rows) {
    if (before && (r.date > before.date || (r.date === before.date && r.workout_id >= before.id))) continue;
    let s = out[out.length - 1];
    if (!s || s.workoutId !== r.workout_id) out.push((s = { workoutId: r.workout_id, date: r.date, sets: [] }));
    s.sets.push({ reps: r.reps, weight: r.weight, seconds: r.seconds });
  }
  return out;
}

/** The best single set (estimated 1RM for weights, reps or seconds otherwise) and the session's total work. */
function score(kind: ExerciseKind, sets: SetValues[]) {
  let best = 0, total = 0;
  for (const s of sets) {
    const v = kind === 'weight' ? (s.weight ?? 0) * (1 + (s.reps ?? 0) / 30) || (s.reps ?? 0) * 0.01
      : kind === 'reps' ? s.reps ?? 0 : s.seconds ?? 0;
    best = Math.max(best, v);
    total += kind === 'weight' ? (s.weight ?? 0) * (s.reps ?? 0) || (s.reps ?? 0) : kind === 'reps' ? s.reps ?? 0 : s.seconds ?? 0;
  }
  return { best, total };
}

const topSet = (kind: ExerciseKind, sets: SetValues[]) => {
  let top: SetValues | null = null;
  for (const s of sets) {
    if (!top) { top = s; continue; }
    if (kind === 'weight' ? (s.weight ?? 0) > (top.weight ?? 0) || ((s.weight ?? 0) === (top.weight ?? 0) && (s.reps ?? 0) > (top.reps ?? 0))
      : kind === 'reps' ? (s.reps ?? 0) > (top.reps ?? 0) : (s.seconds ?? 0) > (top.seconds ?? 0)) top = s;
  }
  return top;
};
const fmtSet = (kind: ExerciseKind, s: SetValues) =>
  kind === 'weight' ? (s.weight ? `${kg(s.weight)} × ${s.reps ?? 0}` : `${s.reps ?? 0} reps`) : kind === 'reps' ? `${s.reps ?? 0} reps` : `${s.seconds ?? 0} s`;

/** Is a session a new personal best (best set beats every earlier session)? */
const isPr = (kind: ExerciseKind, prior: Session[], sets: SetValues[]) =>
  prior.length > 0 && score(kind, sets).best > Math.max(...prior.map((p) => score(kind, p.sets).best)) + 1e-6;

/** Progress check: how many sessions since the last one that beat everything before it (best set, or total work). */
function hint(e: ExRow, hist: Session[], staleAfter: number): OverloadHint | null {
  if (!hist.length) return null;
  let bestBest = -1, bestTotal = -1, since = 0;
  for (const s of hist) {
    const sc = score(e.kind, s.sets);
    if (sc.best > bestBest + 1e-6 || sc.total > bestTotal + 1e-6) since = 0;
    else since++;
    bestBest = Math.max(bestBest, sc.best);
    bestTotal = Math.max(bestTotal, sc.total);
  }
  const last = hist[hist.length - 1];
  const top = topSet(e.kind, last.sets) ?? { reps: null, weight: null, seconds: null };
  let next: SetValues, suggestion: string;
  if (e.kind === 'weight' && top.weight) {
    // Double progression: add reps up to 12, then add weight and drop back to 8.
    next = (top.reps ?? 0) >= 12 ? { weight: top.weight + e.increment, reps: 8, seconds: null } : { weight: top.weight, reps: (top.reps ?? 0) + 1, seconds: null };
    suggestion = `Try ${fmtSet('weight', next)}`;
  } else if (e.kind === 'time') {
    next = { reps: null, weight: null, seconds: (top.seconds ?? 0) + e.increment };
    suggestion = `Try holding ${next.seconds} s`;
  } else {
    next = { reps: (top.reps ?? 0) + Math.max(1, Math.round(e.increment)), weight: top.weight, seconds: null };
    suggestion = `Try ${next.reps} reps`;
  }
  const best = hist.reduce<SetValues | null>((b, s) => {
    const t = topSet(e.kind, s.sets);
    return !b || (t && score(e.kind, [t]).best > score(e.kind, [b]).best) ? t : b;
  }, null);
  return { exerciseId: e.id, name: e.name, sinceProgress: since, stale: since >= staleAfter, best: best ? fmtSet(e.kind, best) : '', suggestion, next, lastDate: last.date };
}

// ---------------------------------------------------------------- workouts

interface WRow {
  id: number; date: string; name: string; template_id: number | null; source: 'manual' | 'garmin'; garmin_id: number | null; type: string;
  started_at: string | null; finished_at: string | null; duration_s: number | null; distance_m: number | null; calories: number | null; avg_hr: number | null; notes: string;
}

function toWorkout(w: WRow, withHints = false): Workout {
  const sets = all<SetRow>('SELECT * FROM exercise_set WHERE workout_id = ? ORDER BY position, id', w.id);
  const order: number[] = [];
  for (const s of sets) if (!order.includes(s.exercise_id)) order.push(s.exercise_id);
  const settings = getSettings();
  const prs: string[] = [];
  let volume = 0;
  const exercises: WorkoutExercise[] = order.map((eid) => {
    const e = get<ExRow>('SELECT * FROM exercise WHERE id = ?', eid)!;
    const mine = sets.filter((s) => s.exercise_id === eid);
    const entries: SetEntry[] = mine.map((s) => ({ id: s.id, reps: s.reps, weight: s.weight, seconds: s.seconds, done: !!s.done }));
    const doneVals = entries.filter((s) => s.done);
    for (const s of doneVals) volume += (s.weight ?? 0) * (s.reps ?? 0);
    const prior = sessions(eid, { date: w.date, id: w.id });
    const pr = doneVals.length > 0 && isPr(e.kind, prior, doneVals);
    if (pr) prs.push(e.name);
    const lastS = prior[prior.length - 1];
    return {
      exercise: toExercise(e), sets: entries, pr,
      last: lastS ? { date: lastS.date, sets: lastS.sets } : null,
      hint: withHints ? hint(e, prior, settings.staleAfter) : null,
    };
  });
  return {
    id: w.id, date: w.date, name: w.name, templateId: w.template_id, source: w.source, garminId: w.garmin_id, type: w.type,
    startedAt: w.started_at, finishedAt: w.finished_at, durationS: w.duration_s, distanceM: w.distance_m, calories: w.calories, avgHr: w.avg_hr,
    notes: w.notes, exercises, prs, setCount: sets.filter((s) => s.done).length, volume: Math.round(volume),
  };
}

const activeRow = () => get<WRow>("SELECT * FROM workout WHERE source = 'manual' AND started_at IS NOT NULL AND finished_at IS NULL ORDER BY id DESC LIMIT 1");
const workoutRow = (id: number) => {
  const w = get<WRow>('SELECT * FROM workout WHERE id = ?', id);
  if (!w) throw new Error('That workout has gone');
  return w;
};
const nextPos = (workoutId: number) => (get<{ p: number | null }>('SELECT MAX(position) AS p FROM exercise_set WHERE workout_id = ?', workoutId)!.p ?? -1) + 1;

/** Put an exercise's sets into a workout: last session's numbers if there are any, else the plan. */
function addSetsFor(workoutId: number, exerciseId: number, planned?: { sets: number; reps: number }) {
  const e = get<ExRow>('SELECT * FROM exercise WHERE id = ?', exerciseId);
  if (!e) throw new Error('That exercise has gone');
  const prev = sessions(exerciseId).pop();
  const count = planned?.sets ?? prev?.sets.length ?? 3;
  const ins = db.prepare('INSERT INTO exercise_set (workout_id, exercise_id, position, reps, weight, seconds) VALUES (?, ?, ?, ?, ?, ?)');
  let pos = nextPos(workoutId);
  for (let i = 0; i < count; i++) {
    const p = prev?.sets[Math.min(i, prev.sets.length - 1)];
    const reps = e.kind === 'time' ? null : p?.reps ?? planned?.reps ?? 10;
    ins.run(workoutId, exerciseId, pos++, reps, e.kind === 'weight' ? p?.weight ?? null : null, e.kind === 'time' ? p?.seconds ?? 30 : null);
  }
}

export function startWorkout(p: { templateId?: unknown; name?: unknown }): Workout {
  if (activeRow()) throw new Error('A workout is already going: finish or discard it first');
  const tid = p.templateId ? Number(p.templateId) : null;
  const t = tid ? get<{ id: number; name: string }>('SELECT id, name FROM workout_template WHERE id = ?', tid) : undefined;
  if (tid && !t) throw new Error('That saved workout has gone');
  const name = str(p.name, 60) || t?.name || 'Workout';
  const r = db.prepare("INSERT INTO workout (date, name, template_id, source, type, started_at) VALUES (?, ?, ?, 'manual', 'strength_training', ?)")
    .run(localDate(), name, t?.id ?? null, new Date().toISOString());
  const id = Number(r.lastInsertRowid);
  if (t) for (const te of all<{ exercise_id: number; sets: number; reps: number }>('SELECT * FROM template_exercise WHERE template_id = ? ORDER BY position, id', t.id)) addSetsFor(id, te.exercise_id, te);
  return toWorkout(workoutRow(id), true);
}

const editable = (id: number) => {
  const w = workoutRow(id);
  if (w.source !== 'manual') throw new Error('Garmin workouts are read-only here');
  return w;
};

export function addExerciseToWorkout(workoutId: number, p: { exerciseId?: unknown; name?: unknown; kind?: unknown }) {
  editable(workoutId);
  const eid = p.exerciseId ? Number(p.exerciseId) : createExercise(p).id;
  addSetsFor(workoutId, eid);
}

export function removeExerciseFromWorkout(workoutId: number, exerciseId: number) {
  editable(workoutId);
  db.prepare('DELETE FROM exercise_set WHERE workout_id = ? AND exercise_id = ?').run(workoutId, exerciseId);
}

export function addSet(workoutId: number, exerciseId: number) {
  editable(workoutId);
  const last = get<SetRow>('SELECT * FROM exercise_set WHERE workout_id = ? AND exercise_id = ? ORDER BY position DESC, id DESC LIMIT 1', workoutId, exerciseId);
  const maxPos = last?.position ?? nextPos(workoutId);
  // Slot it straight after this exercise's last set.
  db.prepare('UPDATE exercise_set SET position = position + 1 WHERE workout_id = ? AND position > ?').run(workoutId, maxPos);
  db.prepare('INSERT INTO exercise_set (workout_id, exercise_id, position, reps, weight, seconds) VALUES (?, ?, ?, ?, ?, ?)')
    .run(workoutId, exerciseId, maxPos + 1, last?.reps ?? 10, last?.weight ?? null, last?.seconds ?? null);
}

export function updateSet(id: number, p: { reps?: unknown; weight?: unknown; seconds?: unknown; done?: unknown }) {
  const s = get<SetRow>('SELECT * FROM exercise_set WHERE id = ?', id);
  if (!s) throw new Error('That set has gone');
  editable(s.workout_id);
  const reps = p.reps === undefined ? s.reps : numOrNull(p.reps, 0, 500);
  const weight = p.weight === undefined ? s.weight : numOrNull(p.weight, 0, 500);
  const seconds = p.seconds === undefined ? s.seconds : numOrNull(p.seconds, 0, 36000);
  const done = p.done === undefined ? s.done : p.done ? 1 : 0;
  db.prepare('UPDATE exercise_set SET reps = ?, weight = ?, seconds = ?, done = ? WHERE id = ?')
    .run(reps === null ? null : Math.round(reps), weight, seconds === null ? null : Math.round(seconds), done, id);
}

export function deleteSet(id: number) {
  const s = get<SetRow>('SELECT * FROM exercise_set WHERE id = ?', id);
  if (!s) return;
  editable(s.workout_id);
  db.prepare('DELETE FROM exercise_set WHERE id = ?').run(id);
}

const note = (kind: 'plane' | 'bubble', text: string) => db.prepare("INSERT INTO notification (kind, building_id, text) VALUES (?, 'gym', ?)").run(kind, text);

/** Finish: drop the sets you didn't tick, save the time, and celebrate. */
export function finishWorkout(id: number): Workout {
  const w = editable(id);
  if (w.finished_at) return toWorkout(w);
  db.prepare('DELETE FROM exercise_set WHERE workout_id = ? AND done = 0').run(id);
  if (!get('SELECT 1 FROM exercise_set WHERE workout_id = ?', id)) throw new Error('Tick at least one set first (or discard the workout)');
  const now = new Date();
  const dur = w.started_at ? Math.max(60, Math.round((now.getTime() - new Date(w.started_at).getTime()) / 1000)) : null;
  db.prepare('UPDATE workout SET finished_at = ?, duration_s = COALESCE(duration_s, ?) WHERE id = ?').run(now.toISOString(), dur, id);
  const done = toWorkout(workoutRow(id));
  note('plane', `💪 ${done.name} done: ${done.setCount} sets${done.prs.length ? ` · New PR: ${done.prs.join(', ')} 🏆` : ''}`);
  return done;
}

export function discardWorkout(id: number) {
  const w = editable(id);
  if (w.finished_at) throw new Error('That workout is already saved. Delete it from your history instead');
  deleteWorkout(id);
}

export function deleteWorkout(id: number) {
  const w = workoutRow(id);
  // A Garmin workout would only come back at the next sync, so keep a note not to import it again.
  if (w.garmin_id) setDoc('garmin_ignored', [...new Set([...getDoc<number[]>('garmin_ignored', []), w.garmin_id])].slice(-500));
  db.prepare('DELETE FROM exercise_set WHERE workout_id = ?').run(id);
  db.prepare('DELETE FROM workout WHERE id = ?').run(id);
}

export function updateWorkout(id: number, p: { name?: unknown; notes?: unknown; date?: unknown }) {
  const w = workoutRow(id);
  const name = p.name === undefined ? w.name : str(p.name, 60) || w.name;
  const notes = p.notes === undefined ? w.notes : str(p.notes, 2000);
  const date = typeof p.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.date) && w.source === 'manual' ? p.date : w.date;
  db.prepare('UPDATE workout SET name = ?, notes = ?, date = ? WHERE id = ?').run(name, notes, date, id);
}

/** Log something without sets: a class, a swim, a walk the watch missed. */
export function logQuick(p: { name?: unknown; type?: unknown; minutes?: unknown; date?: unknown }): Workout {
  const name = str(p.name, 60);
  if (!name) throw new Error('What did you do?');
  const mins = numOrNull(p.minutes, 1, 600);
  const date = typeof p.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.date) && p.date <= localDate() ? p.date : localDate();
  const type = str(p.type, 40) || 'other';
  const r = db.prepare("INSERT INTO workout (date, name, source, type, finished_at, duration_s) VALUES (?, ?, 'manual', ?, ?, ?)")
    .run(date, name, type, new Date().toISOString(), mins ? mins * 60 : null);
  return toWorkout(workoutRow(Number(r.lastInsertRowid)));
}

// ---------------------------------------------------------------- saved workouts

export function listTemplates(): WorkoutTemplate[] {
  const ts = all<{ id: number; name: string }>('SELECT id, name FROM workout_template ORDER BY position, id');
  return ts.map((t) => ({
    id: t.id, name: t.name,
    exercises: all<{ exercise_id: number; name: string; kind: ExerciseKind; sets: number; reps: number }>(
      'SELECT te.exercise_id, e.name, e.kind, te.sets, te.reps FROM template_exercise te JOIN exercise e ON e.id = te.exercise_id WHERE te.template_id = ? ORDER BY te.position, te.id', t.id)
      .map((r): TemplateExercise => ({ exerciseId: r.exercise_id, name: r.name, kind: r.kind, sets: r.sets, reps: r.reps })),
  }));
}

function writeTemplateExercises(tid: number, list: unknown) {
  db.prepare('DELETE FROM template_exercise WHERE template_id = ?').run(tid);
  if (!Array.isArray(list)) return;
  const ins = db.prepare('INSERT INTO template_exercise (template_id, exercise_id, sets, reps, position) VALUES (?, ?, ?, ?, ?)');
  list.slice(0, 30).forEach((x: { exerciseId?: unknown; sets?: unknown; reps?: unknown }, i) => {
    const eid = Number(x?.exerciseId);
    if (!get('SELECT 1 FROM exercise WHERE id = ?', eid)) return;
    ins.run(tid, eid, Math.round(numOrNull(x.sets, 1, 10) ?? 3), Math.round(numOrNull(x.reps, 1, 100) ?? 10), i);
  });
}

export function saveTemplate(id: number | null, p: { name?: unknown; exercises?: unknown }): WorkoutTemplate {
  const name = str(p.name, 60);
  let tid = id;
  if (tid === null) {
    if (!name) throw new Error('Give the workout a name, like Lower A');
    const { m } = get<{ m: number | null }>('SELECT MAX(position) AS m FROM workout_template')!;
    tid = Number(db.prepare('INSERT INTO workout_template (name, position) VALUES (?, ?)').run(name, (m ?? -1) + 1).lastInsertRowid);
  } else {
    if (!get('SELECT 1 FROM workout_template WHERE id = ?', tid)) throw new Error('That saved workout has gone');
    if (name) db.prepare('UPDATE workout_template SET name = ? WHERE id = ?').run(name, tid);
  }
  if (p.exercises !== undefined) writeTemplateExercises(tid, p.exercises);
  return listTemplates().find((t) => t.id === tid)!;
}

/** Turn a finished workout into a saved one. */
export function templateFromWorkout(workoutId: number, name: unknown): WorkoutTemplate {
  const w = toWorkout(workoutRow(workoutId));
  return saveTemplate(null, {
    name: str(name, 60) || w.name,
    exercises: w.exercises.map((x) => ({ exerciseId: x.exercise.id, sets: Math.max(1, x.sets.length), reps: Math.max(...x.sets.map((s) => s.reps ?? 0), 8) })),
  });
}

export function deleteTemplate(id: number) {
  db.prepare('DELETE FROM template_exercise WHERE template_id = ?').run(id);
  db.prepare('DELETE FROM workout_template WHERE id = ?').run(id);
  db.prepare('UPDATE workout SET template_id = NULL WHERE template_id = ?').run(id);
}

// ---------------------------------------------------------------- streaks & counting

/** Workouts that count: finished manual ones and Garmin activities (short strolls don't). */
/** What counts as a workout: not short walks, and not mindfulness sessions from the watch (those belong to a calmer building). */
const COUNTED = `(finished_at IS NOT NULL OR source = 'garmin') AND NOT (type IN ('walking', 'casual_walking') AND COALESCE(duration_s, 0) < 1800) AND type NOT IN ('meditation', 'breathwork', 'mindfulness')`;
export const countedWorkouts = () => all<{ id: number; date: string; name: string; type: string; finished_at: string | null; started_at: string | null; source: string }>(
  `SELECT id, date, name, type, finished_at, started_at, source FROM workout WHERE ${COUNTED} ORDER BY date, id`);

export function weekStreak(target = getSettings().weeklyTarget, today = localDate()) {
  const perWeek = new Map<string, number>();
  for (const w of countedWorkouts()) perWeek.set(mondayOf(w.date), (perWeek.get(mondayOf(w.date)) ?? 0) + 1);
  let monday = mondayOf(today), streak = 0;
  // This week only adds to the streak once it's hit; until then the streak from last week still stands.
  if ((perWeek.get(monday) ?? 0) >= target) streak++;
  for (;;) {
    monday = addDays(monday, -7);
    if ((perWeek.get(monday) ?? 0) >= target) streak++;
    else break;
  }
  return { streak, thisWeek: perWeek.get(mondayOf(today)) ?? 0, perWeek };
}

/** For XP and badges. */
export function gymActivity() {
  const workouts = countedWorkouts();
  // Personal bests in one pass over every set, oldest first.
  const prs: Array<{ at: string; name: string }> = [];
  const rows = all<{ workout_id: number; exercise_id: number; reps: number | null; weight: number | null; seconds: number | null; name: string; kind: ExerciseKind; date: string; finished_at: string | null }>(
    `SELECT s.workout_id, s.exercise_id, s.reps, s.weight, s.seconds, e.name, e.kind, w.date, w.finished_at
     FROM exercise_set s JOIN workout w ON w.id = s.workout_id JOIN exercise e ON e.id = s.exercise_id
     WHERE s.done = 1 AND (w.finished_at IS NOT NULL OR w.source = 'garmin') ORDER BY w.date, w.id`);
  const best = new Map<number, number>();
  for (let i = 0; i < rows.length;) {
    const head = rows[i];
    let j = i;
    while (j < rows.length && rows[j].workout_id === head.workout_id) j++;
    const here = rows.slice(i, j);
    for (const eid of new Set(here.map((r) => r.exercise_id))) {
      const sets = here.filter((r) => r.exercise_id === eid);
      const b = score(sets[0].kind, sets).best;
      const prev = best.get(eid);
      if (prev !== undefined && b > prev + 1e-6) prs.push({ at: head.finished_at ?? `${head.date}T18:00:00`, name: sets[0].name });
      best.set(eid, Math.max(prev ?? -1, b));
    }
    i = j;
  }
  const steps = all<{ date: string }>('SELECT date FROM garmin_day WHERE steps IS NOT NULL AND step_goal IS NOT NULL AND step_goal > 0 AND steps >= step_goal');
  const target = getSettings().weeklyTarget;
  const { perWeek } = weekStreak(target);
  const weeksHit = [...perWeek].filter(([, n]) => n >= target).map(([m]) => m);
  // Best run of weeks in a row.
  let bestStreak = 0, run = 0, prev: string | null = null;
  for (const m of weeksHit.sort()) { run = prev && addDays(prev, 7) === m ? run + 1 : 1; bestStreak = Math.max(bestStreak, run); prev = m; }
  return { workouts, prs, steps, weeksHit, bestStreak };
}

// ---------------------------------------------------------------- Garmin

const HERE = dirname(fileURLToPath(import.meta.url));
const PY = join(HERE, '..', 'garmin', '.venv', 'bin', 'python');
const WORKER = join(HERE, '..', 'garmin', 'garmin.py');
const TOKENS = join(dirname(DB_PATH), 'garmin');
const TOKEN_FILE = join(TOKENS, 'garmin_tokens.json');

const garmin = { syncing: false, error: null as string | null, mfaState: null as unknown };
const installed = () => existsSync(PY) && existsSync(WORKER);
const hasCredentials = () => !!process.env.GARMIN_EMAIL && !!process.env.GARMIN_PASSWORD;

export const garminStatus = (): GarminStatus => ({
  installed: installed(), hasCredentials: hasCredentials(), connected: existsSync(TOKEN_FILE), needsCode: !!garmin.mfaState,
  syncing: garmin.syncing, lastSync: getDoc<string | null>('garmin_last_sync', null), error: garmin.error,
});

interface WorkerReply { ok: boolean; error?: string; auth?: boolean; mfa?: boolean; state?: unknown; name?: string; activities?: GarminActivity[]; days?: GarminDay[] }
export interface GarminActivity {
  id: number; name: string; type: string; start: string | null; durationS: number | null; distanceM: number | null; calories: number | null; avgHr: number | null;
  sets: Array<{ category: string; name: string; reps: number | null; weight: number | null; seconds: number | null }> | null;
}

function runWorker(req: object): Promise<WorkerReply> {
  if (!installed()) return Promise.reject(new Error('The Garmin helper isn’t installed on this Mac'));
  return new Promise((resolve, reject) => {
    // Only what the helper needs: never the rest of .env.
    const env = { PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '', GARMIN_EMAIL: process.env.GARMIN_EMAIL ?? '', GARMIN_PASSWORD: process.env.GARMIN_PASSWORD ?? '' };
    const p = spawn(PY, ['-I', WORKER], { env });
    let out = '', err = '';
    const timer = setTimeout(() => p.kill('SIGKILL'), 5 * 60_000);
    p.stdout.on('data', (d: Buffer) => { out += d.toString(); });
    p.stderr.on('data', (d: Buffer) => { err = (err + d.toString()).slice(-2000); });
    p.on('error', (e) => { clearTimeout(timer); reject(e); });
    p.on('close', () => {
      clearTimeout(timer);
      try { resolve(JSON.parse(out) as WorkerReply); } catch { reject(new Error(`The Garmin helper stopped${err ? `: ${err.trim().split('\n').pop()?.slice(0, 160)}` : ''}`)); }
    });
    p.stdin.end(JSON.stringify({ ...req, tokens: TOKENS }));
  });
}

export async function garminConnect(): Promise<GarminStatus> {
  if (!hasCredentials()) throw new Error('Add GARMIN_EMAIL and GARMIN_PASSWORD to apps/server/.env, then restart the server');
  garmin.error = null;
  const r = await runWorker({ cmd: 'login' });
  if (r.mfa) { garmin.mfaState = r.state; return garminStatus(); }
  if (!r.ok) throw new Error(r.error ?? 'Garmin login failed');
  garmin.mfaState = null;
  void garminSync();
  return garminStatus();
}

export async function garminCode(code: unknown): Promise<GarminStatus> {
  const c = String(code ?? '').replace(/\D/g, '');
  if (!garmin.mfaState) throw new Error('Press Connect first');
  if (c.length < 4) throw new Error('Type the code Garmin sent you');
  const r = await runWorker({ cmd: 'mfa', state: garmin.mfaState, code: c });
  if (!r.ok) throw new Error(r.error ?? 'That code didn’t work');
  garmin.mfaState = null;
  void garminSync();
  return garminStatus();
}

export function garminDisconnect() {
  rmSync(TOKENS, { recursive: true, force: true });
  garmin.mfaState = null;
  garmin.error = null;
}

const pretty = (key: string) => {
  const s = key.replace(/_/g, ' ').toLowerCase().trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};

// Garmin's names for the starter exercises.
const GARMIN_ALIASES: Record<string, string> = {
  BARBELL_BACK_SQUAT: 'Back squat', BACK_SQUAT: 'Back squat', SQUAT: 'Back squat', BARBELL_SQUAT: 'Back squat',
  ROMANIAN_DEADLIFT: 'Romanian deadlift', BARBELL_ROMANIAN_DEADLIFT: 'Romanian deadlift', DUMBBELL_ROMANIAN_DEADLIFT: 'Romanian deadlift',
  BARBELL_DEADLIFT: 'Deadlift', DEADLIFT: 'Deadlift', BARBELL_HIP_THRUST: 'Hip thrust', HIP_THRUST: 'Hip thrust', WEIGHTED_HIP_THRUST: 'Hip thrust',
  LEG_PRESS: 'Leg press', BULGARIAN_SPLIT_SQUAT: 'Bulgarian split squat', DUMBBELL_BULGARIAN_SPLIT_SQUAT: 'Bulgarian split squat',
  WALKING_LUNGE: 'Walking lunges', DUMBBELL_WALKING_LUNGE: 'Walking lunges', LEG_CURL: 'Leg curl', LYING_LEG_CURL: 'Leg curl', SEATED_LEG_CURL: 'Leg curl',
  LEG_EXTENSIONS: 'Leg extension', LEG_EXTENSION: 'Leg extension', CALF_RAISE: 'Calf raise', STANDING_CALF_RAISE: 'Calf raise',
  BARBELL_BENCH_PRESS: 'Bench press', BENCH_PRESS: 'Bench press', DUMBBELL_SHOULDER_PRESS: 'Dumbbell shoulder press', SHOULDER_PRESS: 'Dumbbell shoulder press',
  LAT_PULLDOWN: 'Lat pulldown', SEATED_CABLE_ROW: 'Seated cable row', CABLE_ROW: 'Seated cable row', DUMBBELL_ROW: 'Dumbbell row', ONE_ARM_DUMBBELL_ROW: 'Dumbbell row',
  BICEP_CURL: 'Bicep curl', DUMBBELL_BICEPS_CURL: 'Bicep curl', CURL: 'Bicep curl', TRICEPS_PRESSDOWN: 'Tricep pushdown', TRICEPS_EXTENSION: 'Tricep pushdown',
  LATERAL_RAISE: 'Lateral raise', DUMBBELL_LATERAL_RAISE: 'Lateral raise', CABLE_KICKBACK: 'Cable kickback', HIP_ABDUCTION: 'Hip abduction',
  PULL_UP: 'Pull-up', PUSH_UP: 'Push-up', GLUTE_BRIDGE: 'Glute bridge', HANGING_LEG_RAISE: 'Hanging leg raise', PLANK: 'Plank', SIDE_PLANK: 'Side plank',
};

/** Find or create the MA exercise for a Garmin exercise. */
function exerciseFor(g: { category: string; name: string }, kind: ExerciseKind): number {
  const key = g.name && g.name !== 'UNKNOWN' ? g.name : g.category;
  const byKey = get<{ id: number }>('SELECT id FROM exercise WHERE garmin_key = ?', key);
  if (byKey) return byKey.id;
  const name = key === 'UNKNOWN' ? 'Strength exercise' : GARMIN_ALIASES[key] ?? GARMIN_ALIASES[g.category] ?? pretty(key);
  const byName = get<{ id: number; garmin_key: string | null }>('SELECT id, garmin_key FROM exercise WHERE name = ?', name);
  if (byName) {
    if (!byName.garmin_key) db.prepare('UPDATE exercise SET garmin_key = ? WHERE id = ?').run(key, byName.id);
    return byName.id;
  }
  return Number(db.prepare('INSERT INTO exercise (name, kind, increment, garmin_key) VALUES (?, ?, ?, ?)').run(name, kind, DEFAULT_INC[kind], key).lastInsertRowid);
}

/** Store one Garmin activity: update it, merge it into a workout you logged by hand, or add it. Returns true if it's new. */
function importActivity(a: GarminActivity): boolean {
  const date = (a.start ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const metrics = [a.durationS, a.distanceM, a.calories, a.avgHr] as const;
  const existing = get<{ id: number }>('SELECT id FROM workout WHERE garmin_id = ?', a.id);
  if (existing) {
    db.prepare('UPDATE workout SET duration_s = ?, distance_m = ?, calories = ?, avg_hr = ? WHERE id = ?').run(...metrics, existing.id);
    return false;
  }
  if (getDoc<number[]>('garmin_ignored', []).includes(a.id)) return false;
  const start = a.start ? new Date(a.start.replace(' ', 'T')).getTime() : NaN;
  // The same session logged in MA: a finished strength workout that day, started within 3 hours.
  if (a.type === 'strength_training') {
    const mine = all<{ id: number; started_at: string | null }>("SELECT id, started_at FROM workout WHERE source = 'manual' AND garmin_id IS NULL AND finished_at IS NOT NULL AND date = ? AND type = 'strength_training'", date)
      .find((w) => !w.started_at || !Number.isFinite(start) || Math.abs(new Date(w.started_at).getTime() - start) < 3 * 3600_000);
    if (mine) {
      db.prepare('UPDATE workout SET garmin_id = ?, distance_m = ?, calories = ?, avg_hr = ?, duration_s = COALESCE(?, duration_s) WHERE id = ?')
        .run(a.id, a.distanceM, a.calories, a.avgHr, a.durationS, mine.id);
      return false;
    }
  }
  const r = db.prepare("INSERT INTO workout (date, name, source, garmin_id, type, started_at, finished_at, duration_s, distance_m, calories, avg_hr) VALUES (?, ?, 'garmin', ?, ?, ?, ?, ?, ?, ?, ?)")
    .run(date, str(a.name, 60) || pretty(a.type), a.id, a.type, Number.isFinite(start) ? new Date(start).toISOString() : null, null, ...metrics);
  const wid = Number(r.lastInsertRowid);
  const ins = db.prepare('INSERT INTO exercise_set (workout_id, exercise_id, position, reps, weight, seconds, done) VALUES (?, ?, ?, ?, ?, ?, 1)');
  (a.sets ?? []).forEach((s, i) => {
    const kind: ExerciseKind = s.weight ? 'weight' : s.reps ? 'reps' : 'time';
    ins.run(wid, exerciseFor(s, kind), i, s.reps, s.weight, kind === 'time' ? s.seconds : null);
  });
  return true;
}

const KINDS: Record<string, string> = { running: '🏃🏾‍♀️', strength_training: '🏋🏾‍♀️', cycling: '🚴🏾‍♀️', walking: '🚶🏾‍♀️', swimming: '🏊🏾‍♀️', yoga: '🧘🏾‍♀️', pilates: '🤸🏾‍♀️', hiking: '🥾' };
export const activityEmoji = (type: string) => KINDS[type] ?? (type.includes('run') ? '🏃🏾‍♀️' : type.includes('cycl') ? '🚴🏾‍♀️' : type.includes('swim') ? '🏊🏾‍♀️' : '💪');

/** Store what the helper fetched. The first sync brings in a month of history quietly; after that, each new activity gets a hello. */
export function applyGarmin(r: { activities?: GarminActivity[]; days?: GarminDay[]; weights?: Array<{ date: string; kg: number }> }, quiet: boolean) {
  for (const w of r.weights ?? []) try { addWeight(w.date, w.kg, 'garmin'); } catch { /* odd value */ }
  const fresh: GarminActivity[] = [];
  for (const a of r.activities ?? []) if (importActivity(a)) fresh.push(a);
  const up = db.prepare(`INSERT INTO garmin_day (date, steps, step_goal, resting_hr, active_kcal, body_battery, sleep_s, sleep_score, hrv, hrv_status, wake_at, synced_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(date) DO UPDATE SET steps = excluded.steps, step_goal = excluded.step_goal, resting_hr = excluded.resting_hr,
    active_kcal = excluded.active_kcal, body_battery = excluded.body_battery, sleep_s = excluded.sleep_s, sleep_score = excluded.sleep_score, hrv = excluded.hrv,
    hrv_status = excluded.hrv_status, wake_at = COALESCE(excluded.wake_at, garmin_day.wake_at), synced_at = excluded.synced_at`);
  const at = new Date().toISOString();
  for (const d of r.days ?? []) up.run(d.date, d.steps, d.stepGoal, d.restingHr, d.activeKcal, d.bodyBattery, d.sleepS, d.sleepScore, d.hrv, d.hrvStatus, /^\d\d:\d\d$/.test(d.wakeAt ?? '') ? d.wakeAt! : null, at);
  const counts = (a: GarminActivity) => !(['walking', 'casual_walking'].includes(a.type) && (a.durationS ?? 0) < 1800) && !['meditation', 'breathwork', 'mindfulness'].includes(a.type);
  if (!quiet) for (const a of fresh.filter(counts).slice(0, 3)) note('plane', `${activityEmoji(a.type)} Garmin: ${a.name}${a.durationS ? ` · ${Math.round(a.durationS / 60)} min` : ''} logged`);
}

export async function garminSync(): Promise<GarminStatus> {
  if (garmin.syncing) return garminStatus();
  if (!existsSync(TOKEN_FILE)) throw new Error('Connect Garmin first');
  garmin.syncing = true;
  garmin.error = null;
  try {
    const last = getDoc<string | null>('garmin_last_sync', null);
    const to = localDate();
    // Once, reach back a month so the Garden's wake-up habit has history.
    const backfill = !getDoc<boolean>('garmin_wake_backfill', false);
    const from = last && !backfill ? addDays(localDate(new Date(last)), -2) : addDays(to, -30);
    const skip = all<{ garmin_id: number }>('SELECT garmin_id FROM workout WHERE garmin_id IS NOT NULL').map((r) => r.garmin_id);
    const r = await runWorker({ cmd: 'sync', from, to, skip });
    if (!r.ok) {
      if (r.auth) {
        rmSync(TOKEN_FILE, { force: true }); // the saved login stopped working: ask to connect again
        throw new Error('Garmin signed MA out. Press Connect again on the Garmin tab');
      }
      throw new Error(r.error ?? 'Garmin sync failed');
    }
    applyGarmin(r, !last);
    setDoc('garmin_last_sync', new Date().toISOString());
    setDoc('garmin_wake_backfill', true);
  } catch (e) {
    garmin.error = e instanceof Error ? e.message : String(e);
    throw e;
  } finally {
    garmin.syncing = false;
  }
  return garminStatus();
}

export const garminConnected = () => existsSync(TOKEN_FILE);

/** Strength sessions (Garmin or logged here) from a date on, for the Garden. */
export const strengthSessions = (from: string) =>
  all<{ date: string; name: string }>(`SELECT date, name FROM workout WHERE ${COUNTED} AND type = 'strength_training' AND date >= ? ORDER BY date, id`, from);

/** Every 30 minutes while connected, between 06:00 and 23:00. */
export function startGarminSchedule() {
  const tick = () => {
    const h = new Date().getHours();
    if (!getSettings().autoSync || !existsSync(TOKEN_FILE) || h < 6 || h >= 23) return;
    const last = getDoc<string | null>('garmin_last_sync', null);
    if (last && Date.now() - new Date(last).getTime() < 29 * 60_000) return;
    garminSync().catch(() => undefined);
  };
  setTimeout(tick, 20_000);
  setInterval(tick, 5 * 60_000);
}

// ---------------------------------------------------------------- state

interface DayRow { date: string; steps: number | null; step_goal: number | null; resting_hr: number | null; active_kcal: number | null; body_battery: number | null; sleep_s: number | null; sleep_score: number | null; hrv: number | null; hrv_status: string | null }

export function gymState(): GymState {
  const settings = getSettings();
  const today = localDate();
  const monday = mondayOf(today);
  const { streak, thisWeek } = weekStreak(settings.weeklyTarget, today);
  const counted = countedWorkouts();
  const week = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(monday, i);
    return { date, workouts: counted.filter((w) => w.date === date).map((w) => ({ name: w.name, type: w.type })) };
  });
  const days = all<DayRow>('SELECT * FROM garmin_day WHERE date >= ? ORDER BY date', addDays(today, -13)).map((d): GarminDay => ({
    date: d.date, steps: d.steps, stepGoal: d.step_goal, restingHr: d.resting_hr, activeKcal: d.active_kcal, bodyBattery: d.body_battery,
    sleepS: d.sleep_s, sleepScore: d.sleep_score, hrv: d.hrv, hrvStatus: d.hrv_status,
  }));
  const a = activeRow();
  const recent = all<WRow>(`SELECT * FROM workout WHERE ${COUNTED} ORDER BY date DESC, id DESC LIMIT 20`).map((w) => toWorkout(w));
  // Progress for every exercise done in the last 60 days, the ones that need a push first.
  const used = all<ExRow>(
    `SELECT DISTINCT e.* FROM exercise e JOIN exercise_set s ON s.exercise_id = e.id JOIN workout w ON w.id = s.workout_id
     WHERE s.done = 1 AND (w.finished_at IS NOT NULL OR w.source = 'garmin') AND w.date >= ?`, addDays(today, -60));
  const overload = used.map((e) => hint(e, sessions(e.id), settings.staleAfter)).filter((h): h is OverloadHint => !!h)
    .sort((x, y) => Number(y.stale) - Number(x.stale) || y.sinceProgress - x.sinceProgress || x.name.localeCompare(y.name));
  const g = gymActivity();
  return {
    settings, garmin: garminStatus(), days, week, thisWeek, streak, active: a ? toWorkout(a, true) : null, recent,
    templates: listTemplates(), exercises: listExercises(), overload, totals: { workouts: g.workouts.length, prs: g.prs.length },
  };
}

export const getWorkout = (id: number) => toWorkout(workoutRow(id), true);

/** Once a week (Monday), a bubble when exercises have gone stale. */
export function gymReminders(now = new Date()) {
  const today = localDate(now);
  if (now.getDay() !== 1 || now.getHours() < 9 || getDoc<string>('gym_stale_flag', '') === today) return;
  setDoc('gym_stale_flag', today);
  const s = getSettings();
  const stale = gymState().overload.filter((h) => h.stale);
  if (stale.length) note('bubble', `${stale.length === 1 ? stale[0].name : `${stale.length} exercises`} ready to go up: ${stale[0].suggestion.toLowerCase()} 💪`);
  else if (weekStreak(s.weeklyTarget, today).streak > 0) note('bubble', `New week! ${s.weeklyTarget} workouts keeps the streak going 🔥`);
}
