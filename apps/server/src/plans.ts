import type { DayPlan, PlanMode, PlanPriority, PlanStats } from '@ma/shared';
import { db } from './db.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS day_plan (
    date       TEXT PRIMARY KEY,           -- YYYY-MM-DD (local)
    priorities TEXT NOT NULL DEFAULT '[]', -- JSON PlanPriority[]
    wake       TEXT NOT NULL DEFAULT '06:00',
    bed        TEXT NOT NULL DEFAULT '22:00',
    note       TEXT NOT NULL DEFAULT '',
    planned_at TEXT,                       -- ISO time the ritual was completed
    mode       TEXT                        -- morning | evening | during
  );
`);

const pad = (n: number) => String(n).padStart(2, '0');
export const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return localDate(d);
};

interface Row { date: string; priorities: string; wake: string; bed: string; note: string; planned_at: string | null; mode: PlanMode | null }
const toPlan = (r: Row): DayPlan => ({
  date: r.date, priorities: JSON.parse(r.priorities) as PlanPriority[], wake: r.wake, bed: r.bed, note: r.note, plannedAt: r.planned_at, mode: r.mode,
});

export function getPlan(date: string): DayPlan {
  const r = db.prepare('SELECT * FROM day_plan WHERE date = ?').get(date) as Row | undefined;
  return r ? toPlan(r) : { date, priorities: [], wake: '06:00', bed: '22:00', note: '', plannedAt: null, mode: null };
}

/** Planning the evening before counts as "evening"; on the day before 1pm as "morning". */
function modeFor(date: string, now = new Date()): PlanMode {
  const today = localDate(now);
  if (date > today) return 'evening';
  if (date === today && now.getHours() < 13) return 'morning';
  return 'during';
}

/** Save a plan. `ritual: true` marks the planning ritual as completed now. */
export function savePlan(date: string, p: Partial<DayPlan>, ritual: boolean): DayPlan {
  const cur = getPlan(date);
  const next: DayPlan = {
    ...cur,
    priorities: (p.priorities ?? cur.priorities).slice(0, 5).map((x) => ({
      text: String(x.text ?? '').slice(0, 200), done: !!x.done, start: x.start ?? null, minutes: x.minutes ?? null,
    })),
    wake: p.wake ?? cur.wake,
    bed: p.bed ?? cur.bed,
    note: (p.note ?? cur.note).slice(0, 2000),
  };
  if (ritual && !cur.plannedAt) {
    next.plannedAt = new Date().toISOString();
    next.mode = modeFor(date);
  }
  db.prepare(
    `INSERT INTO day_plan (date, priorities, wake, bed, note, planned_at, mode) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET priorities = excluded.priorities, wake = excluded.wake, bed = excluded.bed,
       note = excluded.note, planned_at = excluded.planned_at, mode = excluded.mode`,
  ).run(date, JSON.stringify(next.priorities), next.wake, next.bed, next.note, next.plannedAt, next.mode);
  return next;
}

export function planStats(): PlanStats {
  const rows = (db.prepare('SELECT * FROM day_plan WHERE planned_at IS NOT NULL ORDER BY date DESC').all() as unknown as Row[]).map(toPlan);
  const planned = new Set(rows.map((r) => r.date));
  // Streak counts back from tomorrow (if already planned) or today.
  let day = planned.has(addDays(localDate(), 1)) ? addDays(localDate(), 1) : localDate();
  if (!planned.has(day)) day = addDays(day, -1); // today not planned yet doesn't break yesterday's streak
  let streak = 0;
  while (planned.has(day)) {
    streak++;
    day = addDays(day, -1);
  }
  // Only finished days count towards the experiment.
  const today = localDate();
  const experiment = { morning: { days: 0, completion: null as number | null }, evening: { days: 0, completion: null as number | null } };
  for (const m of ['morning', 'evening'] as const) {
    const done = rows.filter((r) => r.mode === m && r.date < today && r.priorities.length);
    experiment[m].days = done.length;
    if (done.length) {
      experiment[m].completion = done.reduce((s, r) => s + r.priorities.filter((p) => p.done).length / r.priorities.length, 0) / done.length;
    }
  }
  return { streak, experiment };
}
