import { LIFE_AREAS, sprintWeekOf, sprintWeeks, type DreamProfile, type Goal, type GoalStatus, type GoalTier, type LifeAreaId, type Milestone, type NewGoal, type QuestAnswers, type Sprint, type TownHallState, type WeekReview, type WeeklyAction } from '@ma/shared';
import { db } from './db.ts';
import { localDate } from './plans.ts';
import { aiReady } from './ai.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS kv (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS goal (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    title      TEXT NOT NULL,
    area       TEXT NOT NULL,
    tier       TEXT NOT NULL CHECK (tier IN ('necessary','want','nice')),
    why        TEXT NOT NULL DEFAULT '',
    scene      TEXT NOT NULL DEFAULT '',
    identity   TEXT NOT NULL DEFAULT '',
    milestones TEXT NOT NULL DEFAULT '[]',
    status     TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','done','parked')),
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS sprint (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    start    TEXT NOT NULL,
    end      TEXT NOT NULL,
    goal_ids TEXT NOT NULL DEFAULT '[]'
  );
  CREATE TABLE IF NOT EXISTS weekly_action (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    sprint_id INTEGER NOT NULL REFERENCES sprint(id) ON DELETE CASCADE,
    week      INTEGER NOT NULL,
    goal_id   INTEGER,
    title     TEXT NOT NULL,
    done      INTEGER NOT NULL DEFAULT 0,
    at        TEXT
  );
  CREATE TABLE IF NOT EXISTS week_review (
    sprint_id   INTEGER NOT NULL,
    week        INTEGER NOT NULL,
    wins        TEXT NOT NULL DEFAULT '',
    lessons     TEXT NOT NULL DEFAULT '',
    score       INTEGER NOT NULL DEFAULT 0,
    reviewed_at TEXT NOT NULL,
    PRIMARY KEY (sprint_id, week)
  );
`);

const AREA_IDS = new Set<string>(LIFE_AREAS.map((a) => a.id));
const TIERS = new Set<GoalTier>(['necessary', 'want', 'nice']);
const STATUSES = new Set<GoalStatus>(['active', 'done', 'parked']);
const str = (v: unknown, max: number) => String(v ?? '').slice(0, max);
const area = (v: unknown): LifeAreaId => (AREA_IDS.has(String(v)) ? (String(v) as LifeAreaId) : 'career');

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return localDate(d);
};

// ---------------------------------------------------------------- key/value docs

export function getDoc<T>(key: string, fallback: T): T {
  const r = db.prepare('SELECT value FROM kv WHERE key = ?').get(key) as { value: string } | undefined;
  return r ? (JSON.parse(r.value) as T) : fallback;
}
export function setDoc(key: string, value: unknown) {
  db.prepare('INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
}

const emptyProfile = (): DreamProfile => ({
  summary: '',
  themes: [],
  areas: LIFE_AREAS.map((a) => ({ area: a.id, satisfaction: null, vision: '', chapter: '' })),
  updatedAt: null,
});

export function getProfile(): DreamProfile {
  const p = getDoc<DreamProfile>('dream_profile', emptyProfile());
  // Always return every area in the canonical order.
  const byId = new Map(p.areas.map((a) => [a.area, a]));
  return { ...p, areas: LIFE_AREAS.map((a) => byId.get(a.id) ?? { area: a.id, satisfaction: null, vision: '', chapter: '' }) };
}

export function saveProfile(patch: Partial<DreamProfile>): DreamProfile {
  const cur = getProfile();
  const byId = new Map((patch.areas ?? []).map((a) => [a.area, a]));
  const next: DreamProfile = {
    summary: str(patch.summary ?? cur.summary, 1000),
    themes: (patch.themes ?? cur.themes).slice(0, 12).map((t) => str(t, 80)),
    areas: cur.areas.map((a) => {
      const u = byId.get(a.area);
      if (!u) return a;
      const s = u.satisfaction === undefined ? a.satisfaction : u.satisfaction;
      return {
        area: a.area,
        satisfaction: s === null ? null : Math.max(1, Math.min(10, Math.round(Number(s)))),
        vision: str(u.vision ?? a.vision, 1500),
        chapter: str(u.chapter ?? a.chapter, 400),
      };
    }),
    updatedAt: new Date().toISOString(),
  };
  setDoc('dream_profile', next);
  return next;
}

export const getQuest = () => getDoc<QuestAnswers>('discovery_quest', {});
export function saveQuestStep(step: string, answers: Record<string, string>): QuestAnswers {
  const q = getQuest();
  q[str(step, 40)] = Object.fromEntries(Object.entries(answers ?? {}).slice(0, 20).map(([k, v]) => [str(k, 40), str(v, 6000)]));
  setDoc('discovery_quest', q);
  return q;
}

// ---------------------------------------------------------------- goals

interface GoalRow { id: number; title: string; area: string; tier: GoalTier; why: string; scene: string; identity: string; milestones: string; status: GoalStatus; created_at: string }
const toGoal = (r: GoalRow): Goal => ({
  id: r.id, title: r.title, area: area(r.area), tier: r.tier, why: r.why, scene: r.scene, identity: r.identity,
  milestones: JSON.parse(r.milestones) as Milestone[], status: r.status, createdAt: r.created_at,
});

export const listGoals = () => (db.prepare(`SELECT * FROM goal ORDER BY status = 'active' DESC, CASE tier WHEN 'necessary' THEN 0 WHEN 'want' THEN 1 ELSE 2 END, id`).all() as unknown as GoalRow[]).map(toGoal);
const getGoal = (id: number) => {
  const r = db.prepare('SELECT * FROM goal WHERE id = ?').get(id) as GoalRow | undefined;
  return r ? toGoal(r) : null;
};

export function createGoal(g: NewGoal): Goal {
  if (!str(g.title, 200).trim()) throw new Error('A goal needs a title');
  const { lastInsertRowid } = db
    .prepare('INSERT INTO goal (title, area, tier, why, scene, identity) VALUES (?, ?, ?, ?, ?, ?)')
    .run(str(g.title, 200).trim(), area(g.area), TIERS.has(g.tier) ? g.tier : 'want', str(g.why, 2000), str(g.scene, 2000), str(g.identity, 1000));
  return getGoal(Number(lastInsertRowid))!;
}

export function updateGoal(id: number, p: Partial<Goal>): Goal | null {
  const cur = getGoal(id);
  if (!cur) return null;
  const milestones = (p.milestones ?? cur.milestones).slice(0, 30).map((m) => ({ id: str(m.id, 40) || crypto.randomUUID().slice(0, 8), text: str(m.text, 300), done: !!m.done }));
  db.prepare('UPDATE goal SET title = ?, area = ?, tier = ?, why = ?, scene = ?, identity = ?, milestones = ?, status = ? WHERE id = ?').run(
    str(p.title ?? cur.title, 200).trim() || cur.title,
    area(p.area ?? cur.area),
    p.tier && TIERS.has(p.tier) ? p.tier : cur.tier,
    str(p.why ?? cur.why, 2000),
    str(p.scene ?? cur.scene, 2000),
    str(p.identity ?? cur.identity, 1000),
    JSON.stringify(milestones),
    p.status && STATUSES.has(p.status) ? p.status : cur.status,
    id,
  );
  return getGoal(id);
}

export function deleteGoal(id: number) {
  db.prepare('DELETE FROM goal WHERE id = ?').run(id);
  db.prepare('UPDATE weekly_action SET goal_id = NULL WHERE goal_id = ?').run(id);
}

// ---------------------------------------------------------------- sprints & weekly actions

interface SprintRow { id: number; start: string; end: string; goal_ids: string }
const toSprint = (r: SprintRow): Sprint => ({ id: r.id, start: r.start, end: r.end, goalIds: JSON.parse(r.goal_ids) as number[] });

/** The sprint running today, else the next one queued. */
export function currentSprint(today = localDate()): Sprint | null {
  const r = (db.prepare('SELECT * FROM sprint WHERE end >= ? ORDER BY start LIMIT 1').get(today) as SprintRow | undefined);
  return r ? toSprint(r) : null;
}

export const weekOf = (s: Sprint, date = localDate()) => sprintWeekOf(s.start, date);

const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);
const getSprint = (id: number) => {
  const r = db.prepare('SELECT * FROM sprint WHERE id = ?').get(id) as SprintRow | undefined;
  return r ? toSprint(r) : null;
};
function assertFree(start: string, end: string, except = 0) {
  if (db.prepare('SELECT id FROM sprint WHERE id != ? AND end >= ? AND start <= ?').get(except, start, end)) throw new Error('Another sprint already covers some of those weeks');
}

/** A sprint can start on any day; its 12 weeks are counted from that day. */
export function createSprint(start: string, goalIds: number[]): Sprint {
  const s = isDate(start) ? start : localDate();
  const end = sprintWeeks(s)[11][1];
  assertFree(s, end);
  const { lastInsertRowid } = db.prepare('INSERT INTO sprint (start, end, goal_ids) VALUES (?, ?, ?)').run(s, end, JSON.stringify(goalIds.slice(0, 3).map(Number)));
  return getSprint(Number(lastInsertRowid))!;
}

export function updateSprint(id: number, p: { goalIds?: number[]; end?: string; start?: string }): Sprint | null {
  const s = getSprint(id);
  if (!s) return null;
  let { start, end } = s;
  // The start date can move until the sprint has begun (and never into the past).
  if (isDate(p.start) && p.start !== s.start) {
    const today = localDate();
    if (s.start <= today) throw new Error('This sprint has already started');
    if (p.start < today) throw new Error('Pick a start date from today onwards');
    start = p.start;
    const oldWeeks = sprintWeeks(s.start), newWeeks = sprintWeeks(start);
    end = newWeeks[11][1];
    assertFree(start, end, id);
    // Actions keep their week number; a calendar slot keeps its place in that week (clamped to the new week's days).
    const dayDiff = (a: string, b: string) => Math.round((new Date(`${b}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 864e5);
    for (const a of listActions(id).filter((x) => x.when)) {
      const [from] = oldWeeks[a.week - 1];
      const [nFrom, nTo] = newWeeks[a.week - 1];
      const offset = Math.max(0, Math.min(dayDiff(nFrom, nTo), dayDiff(from, a.when!.slice(0, 10))));
      db.prepare('UPDATE weekly_action SET at = ? WHERE id = ?').run(`${addDays(nFrom, offset)}T${a.when!.slice(11)}`, a.id);
    }
  }
  // `end` may only move earlier (ending a sprint early), never past 12 weeks.
  if (isDate(p.end) && p.end < end) end = p.end < start ? start : p.end;
  db.prepare('UPDATE sprint SET goal_ids = ?, start = ?, end = ? WHERE id = ?').run(JSON.stringify((p.goalIds ?? s.goalIds).slice(0, 3).map(Number)), start, end, id);
  return getSprint(id);
}

interface ActionRow { id: number; sprint_id: number; week: number; goal_id: number | null; title: string; done: number; at: string | null }
const toAction = (r: ActionRow): WeeklyAction => ({ id: r.id, sprintId: r.sprint_id, week: r.week, goalId: r.goal_id, title: r.title, done: !!r.done, when: r.at });
const WHEN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

export const listActions = (sprintId: number) => (db.prepare('SELECT * FROM weekly_action WHERE sprint_id = ? ORDER BY week, id').all(sprintId) as unknown as ActionRow[]).map(toAction);

export function createAction(a: Partial<WeeklyAction>): WeeklyAction {
  const title = str(a.title, 200).trim();
  if (!title || !a.sprintId) throw new Error('An action needs a sprint and a title');
  const week = Math.max(1, Math.min(12, Number(a.week) || 1));
  const { lastInsertRowid } = db
    .prepare('INSERT INTO weekly_action (sprint_id, week, goal_id, title, at) VALUES (?, ?, ?, ?, ?)')
    .run(Number(a.sprintId), week, a.goalId ?? null, title, a.when && WHEN.test(a.when) ? a.when : null);
  return toAction(db.prepare('SELECT * FROM weekly_action WHERE id = ?').get(Number(lastInsertRowid)) as unknown as ActionRow);
}

export function updateAction(id: number, p: Partial<WeeklyAction>): WeeklyAction | null {
  const r = db.prepare('SELECT * FROM weekly_action WHERE id = ?').get(id) as ActionRow | undefined;
  if (!r) return null;
  const cur = toAction(r);
  const when = p.when === undefined ? cur.when : p.when && WHEN.test(p.when) ? p.when : null;
  db.prepare('UPDATE weekly_action SET title = ?, done = ?, goal_id = ?, at = ? WHERE id = ?').run(
    str(p.title ?? cur.title, 200).trim() || cur.title, (p.done ?? cur.done) ? 1 : 0, p.goalId === undefined ? cur.goalId : p.goalId, when, id,
  );
  return toAction(db.prepare('SELECT * FROM weekly_action WHERE id = ?').get(id) as unknown as ActionRow);
}

export const deleteAction = (id: number) => db.prepare('DELETE FROM weekly_action WHERE id = ?').run(id);

// ---------------------------------------------------------------- weekly review

interface ReviewRow { sprint_id: number; week: number; wins: string; lessons: string; score: number; reviewed_at: string }
const toReview = (r: ReviewRow): WeekReview => ({ sprintId: r.sprint_id, week: r.week, wins: r.wins, lessons: r.lessons, score: r.score, reviewedAt: r.reviewed_at });

export function saveReview(sprintId: number, week: number, p: Partial<WeekReview>): WeekReview {
  const acts = listActions(sprintId).filter((a) => a.week === week);
  const score = acts.length ? Math.round((acts.filter((a) => a.done).length / acts.length) * 100) : 0;
  db.prepare(
    `INSERT INTO week_review (sprint_id, week, wins, lessons, score, reviewed_at) VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(sprint_id, week) DO UPDATE SET wins = excluded.wins, lessons = excluded.lessons, score = excluded.score, reviewed_at = excluded.reviewed_at`,
  ).run(sprintId, week, str(p.wins, 3000), str(p.lessons, 3000), score, new Date().toISOString());
  return toReview(db.prepare('SELECT * FROM week_review WHERE sprint_id = ? AND week = ?').get(sprintId, week) as unknown as ReviewRow);
}

// ---------------------------------------------------------------- everything at once

export function townHallState(): TownHallState {
  const sprint = currentSprint();
  return {
    profile: getProfile(),
    quest: getQuest(),
    goals: listGoals(),
    sprint,
    week: sprint ? weekOf(sprint) : 0,
    actions: sprint ? listActions(sprint.id) : [],
    reviews: sprint ? (db.prepare('SELECT * FROM week_review WHERE sprint_id = ? ORDER BY week').all(sprint.id) as unknown as ReviewRow[]).map(toReview) : [],
    aiReady: aiReady(),
  };
}
