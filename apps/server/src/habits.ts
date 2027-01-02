/**
 * 🌱 The Garden: up to five habits, each a plant that grows with its streak. A habit is "x times a day" or
 * "x times a week". Most are ticked by hand; auto habits fill themselves in from Garmin (waking up by a set
 * time, strength sessions per week).
 */
import { HABIT_AUTO, MAX_HABITS, WAKE_GRACE_MIN, type GardenState, type Habit, type HabitAuto, type HabitDay, type HabitPeriod } from '@ma/shared';
import { db } from './db.ts';
import { garminConnected, strengthSessions } from './gym.ts';
import { localDate } from './plans.ts';
import { getDoc, setDoc } from './townhall.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS habit (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    emoji       TEXT NOT NULL DEFAULT '🌱',
    target      INTEGER NOT NULL DEFAULT 1,
    period      TEXT NOT NULL DEFAULT 'day',
    auto        TEXT,
    wake_by     TEXT,
    position    REAL NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    archived_at TEXT
  );
  CREATE TABLE IF NOT EXISTS habit_tick (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    habit_id INTEGER NOT NULL,
    date     TEXT NOT NULL,
    at       TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE INDEX IF NOT EXISTS habit_tick_day ON habit_tick (habit_id, date);
`);

interface Row { id: number; name: string; emoji: string; target: number; period: HabitPeriod; auto: HabitAuto | null; wake_by: string | null; position: number; created_at: string; archived_at: string | null }

const all = <T>(sql: string, ...a: Array<string | number | null>) => db.prepare(sql).all(...a) as T[];
const one = <T>(sql: string, ...a: Array<string | number | null>) => db.prepare(sql).get(...a) as T | undefined;
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return localDate(d);
};
const mondayOf = (date: string) => addDays(date, -((new Date(`${date}T12:00:00`).getDay() + 6) % 7));
const isTime = (v: unknown): v is string => typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const minutes = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
/** Plants by streak: days for daily habits, weeks for weekly ones. */
const STAGES: Record<HabitPeriod, number[]> = { day: [1, 3, 7, 14, 30, 60], week: [1, 2, 4, 8, 12, 26] };

// ---------------------------------------------------------------- what happened each day or week

/** Count per day (daily habits) or per week (weekly habits), keyed by date / Monday. */
function counts(h: Row, from: string): Map<string, { count: number; detail: string | null }> {
  const out = new Map<string, { count: number; detail: string | null }>();
  const bump = (key: string, detail: string | null = null) => {
    const c = out.get(key) ?? { count: 0, detail: null };
    out.set(key, { count: c.count + 1, detail: detail ?? c.detail });
  };
  const keyOf = (date: string) => (h.period === 'week' ? mondayOf(date) : date);
  if (h.auto === 'wake') {
    const by = minutes(h.wake_by ?? '06:00') + WAKE_GRACE_MIN;
    for (const d of all<{ date: string; wake_at: string }>('SELECT date, wake_at FROM garmin_day WHERE wake_at IS NOT NULL AND date >= ?', from)) {
      const ok = minutes(d.wake_at) <= by;
      out.set(keyOf(d.date), { count: ok ? 1 : 0, detail: `Up ${d.wake_at}` });
    }
  } else if (h.auto === 'strength') {
    for (const s of strengthSessions(from)) bump(keyOf(s.date), s.name);
  } else {
    for (const t of all<{ date: string }>('SELECT date FROM habit_tick WHERE habit_id = ? AND date >= ?', h.id, from)) bump(keyOf(t.date));
  }
  return out;
}

function buildHabit(h: Row, today = localDate()): Habit {
  const week = h.period === 'week';
  const nowKey = week ? mondayOf(today) : today;
  const step = week ? 7 : 1;
  // Look back far enough for a long streak.
  const from = addDays(nowKey, -(week ? 7 * 60 : 400));
  const c = counts(h, from);
  const started = week ? mondayOf(h.created_at.slice(0, 10)) : h.created_at.slice(0, 10);
  const hasData = (key: string) => {
    if (h.auto === 'wake') return c.has(key);
    // Strength sessions exist before the habit did; hand-ticked habits start on the day they're made.
    if (h.auto === 'strength') return true;
    return key >= started;
  };
  const dayOf = (key: string): HabitDay => {
    const v = c.get(key);
    const count = v?.count ?? 0;
    return { key, count, done: count >= h.target, unknown: !v && !hasData(key), detail: v?.detail ?? null };
  };
  const now = dayOf(nowKey);
  const history = Array.from({ length: week ? 8 : 14 }, (_, i) => dayOf(addDays(nowKey, -(week ? 7 : 1) * (week ? 7 - i : 13 - i))));
  // Streak: today / this week counts once done; until then it doesn't break anything.
  let streak = 0;
  let key = now.done ? nowKey : addDays(nowKey, -step);
  // A wake-up that Garmin has already seen as late does break it.
  if (h.auto === 'wake' && c.has(nowKey) && !now.done) key = '';
  while (key && key >= from && (c.get(key)?.count ?? 0) >= h.target) {
    streak++;
    key = addDays(key, -step);
  }
  let best = 0;
  let run = 0;
  for (let k = from; k <= nowKey; k = addDays(k, step)) {
    run = (c.get(k)?.count ?? 0) >= h.target ? run + 1 : 0;
    best = Math.max(best, run);
  }
  const stage = STAGES[h.period].filter((n) => streak >= n).length;
  return { id: h.id, name: h.name, emoji: h.emoji, target: h.target, period: h.period, auto: h.auto, wakeBy: h.wake_by, createdAt: h.created_at, now, history, streak, best, stage };
}

const rows = () => all<Row>('SELECT * FROM habit WHERE archived_at IS NULL ORDER BY position, id');

export function gardenState(): GardenState {
  return {
    habits: rows().map((h) => buildHabit(h)),
    max: MAX_HABITS,
    garmin: { connected: garminConnected(), lastSync: getDoc<string | null>('garmin_last_sync', null) },
  };
}

// ---------------------------------------------------------------- changing habits

const row = (id: number) => {
  const r = one<Row>('SELECT * FROM habit WHERE id = ? AND archived_at IS NULL', id);
  if (!r) throw new Error('That habit is gone');
  return r;
};

function clean(p: Record<string, unknown>, cur?: Row) {
  const auto = cur ? cur.auto : (Object.keys(HABIT_AUTO) as HabitAuto[]).includes(p.auto as HabitAuto) ? (p.auto as HabitAuto) : null;
  const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 60) : cur?.name ?? (auto ? HABIT_AUTO[auto].name : '');
  if (!name) throw new Error('Give the habit a name');
  const emoji = typeof p.emoji === 'string' && p.emoji.trim() ? [...p.emoji.trim()].slice(0, 4).join('') : cur?.emoji ?? (auto ? HABIT_AUTO[auto].emoji : '🌱');
  // Waking up is once a day by nature.
  const period: HabitPeriod = auto === 'wake' ? 'day' : auto === 'strength' ? 'week' : p.period === 'week' || p.period === 'day' ? p.period : cur?.period ?? 'day';
  const t = Number(p.target);
  const target = auto === 'wake' ? 1 : Number.isFinite(t) && t >= 1 ? Math.min(period === 'day' ? 20 : 50, Math.round(t)) : cur?.target ?? (auto ? HABIT_AUTO[auto].target : 1);
  const wakeBy = auto === 'wake' ? (isTime(p.wakeBy) ? p.wakeBy : cur?.wake_by ?? '06:00') : null;
  return { name, emoji, period, target, auto, wakeBy };
}

export function createHabit(p: Record<string, unknown>): Habit {
  if (rows().length >= MAX_HABITS) throw new Error(`The Garden holds ${MAX_HABITS} habits at a time. Finish or remove one first: fewer habits, kept well, grow faster.`);
  const v = clean(p);
  if (v.auto && rows().some((h) => h.auto === v.auto)) throw new Error('That Garmin habit is already growing');
  const pos = (one<{ p: number | null }>('SELECT MAX(position) AS p FROM habit')?.p ?? 0) + 1;
  const r = db.prepare('INSERT INTO habit (name, emoji, target, period, auto, wake_by, position) VALUES (?, ?, ?, ?, ?, ?, ?)').run(v.name, v.emoji, v.target, v.period, v.auto, v.wakeBy, pos);
  return buildHabit(row(Number(r.lastInsertRowid)));
}

export function updateHabit(id: number, p: Record<string, unknown>): Habit {
  const v = clean(p, row(id));
  db.prepare('UPDATE habit SET name = ?, emoji = ?, target = ?, period = ?, wake_by = ? WHERE id = ?').run(v.name, v.emoji, v.target, v.period, v.wakeBy, id);
  return buildHabit(row(id));
}

/** Removing keeps the history (and its XP); the plant just leaves the Garden. */
export function removeHabit(id: number) {
  row(id);
  db.prepare("UPDATE habit SET archived_at = datetime('now', 'localtime') WHERE id = ?").run(id);
  return { ok: true as const };
}

export function moveHabit(id: number, dir: -1 | 1) {
  const list = rows();
  const i = list.findIndex((h) => h.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return { ok: true as const };
  [list[i], list[j]] = [list[j], list[i]];
  const up = db.prepare('UPDATE habit SET position = ? WHERE id = ?');
  list.forEach((h, n) => up.run(n + 1, h.id));
  return { ok: true as const };
}

/** One tick (or un-tick) on a day. Garmin habits fill themselves in. */
export function tick(id: number, date: unknown, delta: unknown): Habit {
  const h = row(id);
  if (h.auto) throw new Error('This one ticks itself from Garmin');
  const today = localDate();
  const d = typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date) ? date : today;
  if (d > today) throw new Error('Not in the future');
  if (d < addDays(today, -7)) throw new Error('Only the last week can be changed');
  if (Number(delta) < 0) {
    const last = one<{ id: number }>('SELECT id FROM habit_tick WHERE habit_id = ? AND date = ? ORDER BY id DESC LIMIT 1', id, d);
    if (last) db.prepare('DELETE FROM habit_tick WHERE id = ?').run(last.id);
  } else {
    const n = one<{ n: number }>('SELECT COUNT(*) AS n FROM habit_tick WHERE habit_id = ? AND date = ?', id, d)?.n ?? 0;
    // A daily habit can't be ticked past its target (weekly ones can: a bonus session is fine).
    if (h.period === 'day' && n >= h.target) return buildHabit(h);
    db.prepare('INSERT INTO habit_tick (habit_id, date) VALUES (?, ?)').run(id, d);
  }
  return buildHabit(h);
}

// ---------------------------------------------------------------- XP, badges and hellos

/** Every day or week a habit was kept, from the day it was planted. */
export function gardenActivity() {
  const today = localDate();
  const kept: Array<{ at: string; name: string; period: HabitPeriod }> = [];
  let bestDay = 0;
  let bestWeek = 0;
  for (const h of all<Row>('SELECT * FROM habit')) {
    const planted = h.created_at.slice(0, 10);
    const from = h.period === 'week' ? mondayOf(planted) : planted;
    const end = h.archived_at ? h.archived_at.slice(0, 10) : today;
    const c = counts(h, from);
    const step = h.period === 'week' ? 7 : 1;
    let run = 0;
    for (let k = from; k <= end; k = addDays(k, step)) {
      run = (c.get(k)?.count ?? 0) >= h.target ? run + 1 : 0;
      if (h.period === 'day') bestDay = Math.max(bestDay, run);
      else bestWeek = Math.max(bestWeek, run);
    }
    for (const [key, v] of c) {
      if (v.count < h.target || key < from || key > end) continue;
      // Weekly: dated the Sunday, or today if the week's still going.
      const date = h.period === 'week' ? (addDays(key, 6) > today ? today : addDays(key, 6)) : key;
      kept.push({ at: `${date}T12:00:00`, name: h.name, period: h.period });
    }
  }
  return { kept, bestDay, bestWeek };
}

const note = (text: string) => db.prepare("INSERT INTO notification (kind, building_id, text) VALUES ('bubble', 'garden', ?)").run(text);

/** Say hello when a Garmin habit fills itself in (once per day / week). */
export function announceAuto() {
  const today = localDate();
  const seen = getDoc<Record<string, string>>('habit_announced', {});
  let changed = false;
  for (const h of rows().filter((r) => r.auto)) {
    const x = buildHabit(h, today);
    const key = `${h.id}`;
    if (!x.now.done || seen[key] === x.now.key) continue;
    seen[key] = x.now.key;
    changed = true;
    const streak = x.streak > 1 ? ` ${x.streak} ${h.period === 'week' ? 'weeks' : 'days'} in a row 🔥` : '';
    note(h.auto === 'wake'
      ? `⏰ ${x.now.detail ?? 'Up early'}: “${h.name}” ticked itself.${streak}`
      : `🏋🏾‍♀️ ${x.now.count} strength sessions this week: “${h.name}” done.${streak}`);
  }
  if (changed) setDoc('habit_announced', seen);
}

export function startGardenSchedule(onChange: () => void) {
  const tickAll = () => {
    try {
      announceAuto();
      onChange();
    } catch { /* try again next time */ }
  };
  setTimeout(tickAll, 30_000);
  setInterval(tickAll, 5 * 60_000);
}
