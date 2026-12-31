import type { MANotification, NotificationsState, Routine, RoutineAuto, RoutineId, RoutineItem } from '@ma/shared';
import { ROUTINE_AUTO_LABELS } from '@ma/shared';
import { getSettings as bedroomSettings, nightOf, times } from './bedroom.ts';
import { db } from './db.ts';
import { mealsPlanned } from './kitchen.ts';
import { localDate } from './plans.ts';
import { currentSprint, getDoc, setDoc, weekOf } from './townhall.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS routine_item (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    routine  TEXT NOT NULL,
    title    TEXT NOT NULL,
    auto     TEXT,
    position REAL NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS routine_check (
    item_id INTEGER NOT NULL,
    period  TEXT NOT NULL,
    done_at TEXT NOT NULL,
    PRIMARY KEY (item_id, period)
  );
  CREATE TABLE IF NOT EXISTS activity (
    kind TEXT NOT NULL,
    ref  TEXT NOT NULL,
    at   TEXT NOT NULL,
    PRIMARY KEY (kind, ref)
  );
`);

const DEFAULT_ITEMS: Record<RoutineId, Array<[string, RoutineAuto | null]>> = {
  morning: [
    ['Drink a big glass of water', null],
    ['Listen to the morning broadcast', 'broadcast'],
    ['Plan today and pick your top 3', 'plan-today'],
    ['Move your body', 'workout'],
    ["Say today's affirmation", null],
  ],
  winddown: [
    ['Review today', 'review'],
    ['Journal', 'journal'],
    ['Plan tomorrow', 'plan-tomorrow'],
    ['Phone on charge, away from the bed', null],
    ['Skincare', null],
    ['Play the sleep visualisation', 'visualisation'],
    ["I'm in bed", 'in-bed'],
  ],
  weekly: [
    ['Sunday review in the Town Hall', 'week-review'],
    ["Plan next week's sprint actions", 'plan-week'],
    ['Meal plan for the week', 'meal-plan'],
    ['Clear the HQ inbox', 'inbox-zero'],
    ['Look over your goals and dream life', null],
  ],
};
const META: Record<RoutineId, { title: string; emoji: string }> = {
  morning: { title: 'Morning routine', emoji: '☀️' },
  winddown: { title: 'Wind-down routine', emoji: '🌙' },
  weekly: { title: 'Sunday reset', emoji: '🗓️' },
};

// Seed the default checklists once.
if (!getDoc<boolean>('routines_seeded', false)) {
  const ins = db.prepare('INSERT INTO routine_item (routine, title, auto, position) VALUES (?, ?, ?, ?)');
  for (const [r, items] of Object.entries(DEFAULT_ITEMS)) items.forEach(([t, a], i) => ins.run(r, t, a, i));
  setDoc('routines_seeded', true);
}

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return localDate(d);
};
/** Monday of the week a date falls in (weeks run Monday to Sunday, like the sprints). */
export const mondayOf = (date: string) => addDays(date, -((new Date(`${date}T12:00:00`).getDay() + 6) % 7));
const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const noonClock = (m: number) => (m - 720 + 1440) % 1440;

/** Which day (or week) each routine is for right now. */
export function periods(now = new Date()) {
  return { morning: localDate(now), winddown: nightOf(now), weekly: mondayOf(localDate(now)) } satisfies Record<RoutineId, string>;
}

// ---------------------------------------------------------------- activity (things the app can't otherwise see, like pressing play)

export function logActivity(kind: string, ref: string) {
  if (!['broadcast', 'visualisation'].includes(kind) || !/^\d{4}-\d{2}-\d{2}$/.test(ref)) throw new Error('Unknown activity');
  db.prepare('INSERT OR IGNORE INTO activity (kind, ref, at) VALUES (?, ?, ?)').run(kind, ref, new Date().toISOString());
}

// ---------------------------------------------------------------- auto-ticks

const one = (sql: string, ...args: (string | number)[]) => !!db.prepare(sql).get(...args);

function autoDone(auto: RoutineAuto, period: string): boolean {
  switch (auto) {
    case 'broadcast': return one("SELECT 1 FROM activity WHERE kind = 'broadcast' AND ref = ?", period);
    case 'plan-today': return one('SELECT 1 FROM day_plan WHERE date = ? AND planned_at IS NOT NULL', period);
    case 'review': return one('SELECT 1 FROM day_review WHERE date = ? AND done_at IS NOT NULL', period);
    case 'journal': return one("SELECT 1 FROM day_review WHERE date = ? AND TRIM(journal) <> ''", period);
    case 'plan-tomorrow': return one('SELECT 1 FROM day_plan WHERE date = ? AND planned_at IS NOT NULL', addDays(period, 1));
    case 'visualisation': return one("SELECT 1 FROM activity WHERE kind = 'visualisation' AND ref = ?", period);
    case 'in-bed': return one('SELECT 1 FROM sleep_log WHERE night = ?', period);
    case 'week-review': {
      // Reviewed at any point from this Monday to next Monday morning.
      const from = new Date(`${period}T00:00:00`).toISOString(), to = new Date(`${addDays(period, 8)}T00:00:00`).toISOString();
      return one('SELECT 1 FROM week_review WHERE reviewed_at >= ? AND reviewed_at < ?', from, to);
    }
    case 'plan-week': {
      const s = currentSprint(addDays(period, 6));
      if (!s) return false;
      const week = weekOf(s, addDays(period, 7));
      return week >= 1 && one('SELECT 1 FROM weekly_action WHERE sprint_id = ? AND week = ?', s.id, week);
    }
    case 'inbox-zero': return !one('SELECT 1 FROM capture LIMIT 1');
    case 'workout': return one("SELECT 1 FROM workout WHERE date = ? AND (finished_at IS NOT NULL OR source = 'garmin') AND type NOT IN ('meditation', 'breathwork', 'mindfulness')", period);
    // The Sunday reset plans the week ahead, so either week counts.
    case 'meal-plan': return mealsPlanned(period) >= 4 || mealsPlanned(addDays(period, 7)) >= 4;
  }
}

interface ItemRow { id: number; routine: RoutineId; title: string; auto: RoutineAuto | null; position: number }

export function routineItems(routine: RoutineId, period: string): RoutineItem[] {
  const rows = db.prepare('SELECT * FROM routine_item WHERE routine = ? ORDER BY position, id').all(routine) as unknown as ItemRow[];
  const checked = new Set((db.prepare('SELECT item_id FROM routine_check WHERE period = ?').all(period) as Array<{ item_id: number }>).map((r) => r.item_id));
  return rows.map((r) => {
    const auto = r.auto && autoDone(r.auto, period);
    const you = checked.has(r.id);
    return { id: r.id, title: r.title, auto: r.auto, done: !!auto || you, doneBy: auto ? 'auto' : you ? 'you' : null };
  });
}

export function routines(now = new Date()): Routine[] {
  const p = periods(now);
  const s = bedroomSettings();
  const { windDown } = times(s);
  const m = noonClock(now.getHours() * 60 + now.getMinutes());
  const current: Record<RoutineId, boolean> = {
    morning: now.getHours() < 12 && m >= noonClock(toMin(s.wake)),
    winddown: m >= noonClock(toMin(windDown)) && m < noonClock(toMin(s.wake)),
    weekly: now.getDay() === 0,
  };
  const when: Record<RoutineId, string> = { morning: `from ${s.wake}`, winddown: `from ${windDown}`, weekly: 'Sundays' };
  const order: RoutineId[] = (['winddown', 'morning', 'weekly'] as RoutineId[]).sort((a, b) => Number(current[b]) - Number(current[a]));
  return order.map((id) => ({ id, ...META[id], period: p[id], current: current[id], when: when[id], items: routineItems(id, p[id]) }));
}

// ---------------------------------------------------------------- editing

export function check(itemId: number, done: boolean) {
  const r = db.prepare('SELECT routine FROM routine_item WHERE id = ?').get(itemId) as { routine: RoutineId } | undefined;
  if (!r) throw new Error('That item has gone');
  const period = periods()[r.routine];
  if (done) db.prepare('INSERT OR IGNORE INTO routine_check (item_id, period, done_at) VALUES (?, ?, ?)').run(itemId, period, new Date().toISOString());
  else db.prepare('DELETE FROM routine_check WHERE item_id = ? AND period = ?').run(itemId, period);
}

export function addItem(routine: unknown, title: unknown) {
  if (routine !== 'morning' && routine !== 'winddown' && routine !== 'weekly') throw new Error('Unknown routine');
  const t = String(title ?? '').trim().slice(0, 120);
  if (!t) throw new Error('Give it a name');
  const { p } = db.prepare('SELECT MAX(position) AS p FROM routine_item WHERE routine = ?').get(routine) as { p: number | null };
  db.prepare('INSERT INTO routine_item (routine, title, position) VALUES (?, ?, ?)').run(routine, t, (p ?? -1) + 1);
}

export function renameItem(id: number, title: unknown) {
  const t = String(title ?? '').trim().slice(0, 120);
  if (t) db.prepare('UPDATE routine_item SET title = ? WHERE id = ?').run(t, id);
}

export function deleteItem(id: number) {
  db.prepare('DELETE FROM routine_item WHERE id = ?').run(id);
  db.prepare('DELETE FROM routine_check WHERE item_id = ?').run(id);
}

/** Move an item one place up or down within its routine. */
export function moveItem(id: number, dir: -1 | 1) {
  const r = db.prepare('SELECT routine FROM routine_item WHERE id = ?').get(id) as { routine: RoutineId } | undefined;
  if (!r) return;
  const rows = db.prepare('SELECT id FROM routine_item WHERE routine = ? ORDER BY position, id').all(r.routine) as Array<{ id: number }>;
  const i = rows.findIndex((x) => x.id === id), j = i + dir;
  if (i < 0 || j < 0 || j >= rows.length) return;
  [rows[i], rows[j]] = [rows[j], rows[i]];
  const set = db.prepare('UPDATE routine_item SET position = ? WHERE id = ?');
  rows.forEach((x, k) => set.run(k, x.id));
}

// ---------------------------------------------------------------- the 🔔 panel

export function notificationsState(): NotificationsState {
  const rows = db.prepare('SELECT id, kind, building_id, text, created_at, seen FROM notification ORDER BY id DESC LIMIT 40').all() as Array<{ id: number; kind: MANotification['kind']; building_id: string | null; text: string; created_at: string; seen: number }>;
  const notifications: MANotification[] = rows.map((r) => ({ id: r.id, kind: r.kind, buildingId: r.building_id as MANotification['buildingId'], text: r.text, createdAt: r.created_at, seen: !!r.seen }));
  return { routines: routines(), notifications, unseen: notifications.filter((n) => !n.seen).length };
}

export const autoLabel = (a: RoutineAuto) => ROUTINE_AUTO_LABELS[a];

// ---------------------------------------------------------------- reminders

/** Morning: a hello at wake-up time. Sunday: a nudge for the weekly reset at 17:00. */
export function routineReminders(now = new Date()) {
  const s = bedroomSettings();
  const flags = getDoc<{ morning?: string; weekly?: string }>('routine_flags', {});
  const hm = now.getHours() * 60 + now.getMinutes();
  const today = localDate(now);
  const note = (kind: 'plane' | 'bubble', building: string | null, text: string) =>
    db.prepare('INSERT INTO notification (kind, building_id, text) VALUES (?, ?, ?)').run(kind, building, text);
  if (flags.morning !== today && hm >= toMin(s.wake) && now.getHours() < 11) {
    flags.morning = today;
    note('plane', null, 'Good morning, Anna ☀️ Your morning routine is in the 🔔');
  }
  if (now.getDay() === 0 && flags.weekly !== today && hm >= 17 * 60 && hm < 22 * 60) {
    flags.weekly = today;
    note('plane', null, 'Sunday reset 🗓️ Review your week and plan the next one');
    note('bubble', 'town-hall', 'Time for your Sunday review');
  }
  setDoc('routine_flags', flags);
}
