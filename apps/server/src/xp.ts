import { BUILDINGS, BUILT, SKILLS, UNLOCK_LEVEL, type Badge, type BuildingId, type Profile, type RoutineId, type SkillId, type XpEvent } from '@ma/shared';
import { getSettings as bedroomSettings, times } from './bedroom.ts';
import { db } from './db.ts';
import { gymActivity } from './gym.ts';
import { chefActivity } from './kitchen.ts';
import { bodyActivity } from './body.ts';
import { gardenActivity } from './habits.ts';
import { localDate } from './plans.ts';
import { routineItems } from './routines.ts';
import { getDoc, getProfile, setDoc } from './townhall.ts';

/**
 * XP is worked out from what's already in the database (missions done, focus time, reviews…),
 * so it can't drift out of step with the app, and old activity counts too.
 * XP is for practice, never for results.
 */

db.exec(`
  CREATE TABLE IF NOT EXISTS badge (
    id        TEXT PRIMARY KEY,
    earned_at TEXT NOT NULL
  );
`);

const all = <T>(sql: string, ...a: (string | number)[]) => db.prepare(sql).all(...a) as T[];
const toMin = (hm: string) => Number(hm.slice(0, 2)) * 60 + Number(hm.slice(3, 5));
const noonClock = (m: number) => (m - 720 + 1440) % 1440;
const sqlTime = (s: string) => (s.includes('T') ? s : `${s.replace(' ', 'T')}Z`); // SQLite datetime('now') is UTC

/** Levels: going from level L to L+1 takes 100 × L XP (skills: 50 × L). */
export function levelFor(xp: number, step = 100) {
  let level = 1, need = step, left = xp;
  while (left >= need) { left -= need; level++; need = step * level; }
  return { level, into: left, need };
}

const ROUTINE_SKILL: Record<RoutineId, SkillId> = { morning: 'planner', winddown: 'dreamer', weekly: 'planner' };

function events(): XpEvent[] {
  const ev: XpEvent[] = [];
  const add = (at: string | null, skill: SkillId, xp: number, reason: string) => { if (at && xp > 0) ev.push({ at: sqlTime(at), skill, xp, reason }); };

  for (const m of all<{ title: string; done_at: string }>('SELECT title, done_at FROM mission WHERE done = 1 AND dropped = 0 AND done_at IS NOT NULL')) add(m.done_at, 'planner', 10, `Mission done: ${m.title}`);
  for (const f of all<{ title: string; started_at: string; ended_at: string; completed: number }>('SELECT title, started_at, ended_at, completed FROM focus_session WHERE ended_at IS NOT NULL')) {
    const mins = Math.max(0, Math.round((new Date(f.ended_at).getTime() - new Date(f.started_at).getTime()) / 60000));
    add(f.ended_at, 'focus', Math.floor(mins / 3) + (f.completed ? 10 : 0), `${mins} min undercover: ${f.title}`);
  }
  for (const p of all<{ date: string; planned_at: string }>('SELECT date, planned_at FROM day_plan WHERE planned_at IS NOT NULL')) add(p.planned_at, 'planner', 15, `Planned ${p.date}`);
  for (const a of all<{ title: string; at: string | null }>('SELECT title, at FROM weekly_action WHERE done = 1')) add(a.at, 'planner', 20, `Sprint action: ${a.title}`);
  for (const r of all<{ week: number; reviewed_at: string }>('SELECT week, reviewed_at FROM week_review')) add(r.reviewed_at, 'planner', 40, `Sunday review, week ${r.week}`);
  for (const g of all<{ title: string; created_at: string; scene: string }>('SELECT title, created_at, scene FROM goal')) add(g.created_at, 'dreamer', g.scene.trim() ? 15 : 10, `Goal set: ${g.title}`);
  const prof = getProfile();
  if (prof.updatedAt) add(prof.updatedAt, 'dreamer', 50, 'Wrote your Dream Life Profile');
  for (const r of all<{ date: string; done_at: string | null; journal: string; updated_at: string }>('SELECT date, done_at, journal, updated_at FROM day_review')) {
    add(r.done_at, 'dreamer', 20, `Reviewed ${r.date}`);
    if (r.journal.trim()) add(r.updated_at, 'dreamer', 10, `Journalled on ${r.date}`);
  }
  const bed = toMin(times(bedroomSettings()).bedtime);
  for (const s of all<{ night: string; in_bed_at: string }>('SELECT night, in_bed_at FROM sleep_log')) {
    const d = new Date(s.in_bed_at);
    const onTime = noonClock(d.getHours() * 60 + d.getMinutes()) <= noonClock(bed) + 15;
    add(s.in_bed_at, 'dreamer', onTime ? 15 : 5, onTime ? 'In bed on time 🌙' : 'In bed (a little late)');
  }
  for (const a of all<{ kind: string; ref: string; at: string }>('SELECT kind, ref, at FROM activity')) {
    if (a.kind === 'broadcast') add(a.at, 'scholar', 10, `Listened to the news (${a.ref})`);
    if (a.kind === 'visualisation') add(a.at, 'dreamer', 15, 'Fell asleep to your visualisation');
  }
  for (const v of all<{ at: string }>('SELECT at FROM news_vote')) add(v.at, 'scholar', 1, 'Rated a story');
  // Routines: 5 XP per item you ticked yourself, and 20 for finishing a whole routine.
  const checks = all<{ routine: RoutineId; period: string; done_at: string }>(
    'SELECT i.routine, c.period, c.done_at FROM routine_check c JOIN routine_item i ON i.id = c.item_id');
  for (const c of checks) add(c.done_at, ROUTINE_SKILL[c.routine], 5, `Routine: ${c.routine === 'winddown' ? 'wind-down' : c.routine}`);
  for (const f of finishedRoutines()) add(f.at, ROUTINE_SKILL[f.routine], 20, `Finished your ${f.routine === 'winddown' ? 'wind-down' : f.routine === 'weekly' ? 'Sunday reset' : 'morning'} routine ✨`);
  // Gym: showing up, personal bests, step goals and hitting the weekly target.
  const gym = gymActivity();
  for (const w of gym.workouts) add(w.finished_at ?? w.started_at ?? `${w.date}T18:00:00`, 'athlete', 20, `Workout: ${w.name}`);
  for (const p of gym.prs) add(p.at, 'athlete', 10, `New PR: ${p.name} 🏆`);
  for (const d of gym.steps) add(`${d.date}T21:00:00`, 'athlete', 5, `Step goal on ${d.date}`);
  for (const m of gym.weeksHit) add(`${m}T12:00:00`, 'athlete', 25, `Weekly workout target, week of ${m} 🔥`);
  // Restaurant: cooking, planning a week, adding and rating recipes.
  const chef = chefActivity();
  for (const c of chef.cooks) add(c.at, 'chef', 20, `Batch cooked: ${c.name}`);
  for (const w of chef.weeks) add(w.at, 'chef', 25, `Meal plan for the week of ${w.week} 🍽️`);
  for (const r of chef.recipes) add(r.at, 'chef', 5, `New recipe: ${r.name}`);
  for (const r of chef.ratings) add(r.at, 'chef', 3, `Rated ${r.name}`);
  // Food diary and body: logging the day, hitting protein, weighing in, finishing a phase.
  const bod = bodyActivity();
  for (const d of bod.logged) add(`${d.date}T21:30:00`, 'chef', 5, `Food diary: ${d.date}`);
  for (const d of bod.proteinDays) add(`${d.date}T21:31:00`, 'athlete', 5, `Protein target hit on ${d.date} 💪`);
  for (const w of bod.weighIns) add(w.at.replace(' ', 'T'), 'athlete', 2, `Weighed in (${w.date})`);
  for (const p of bod.phasesDone) add(`${p.endedAt ?? p.start}T12:00:00`, 'athlete', 50, `Finished a ${p.weeks}-week ${p.kind} 🎉`);
  // Garden: every day or week a habit was kept.
  for (const k of gardenActivity().kept) add(k.at, 'gardener', k.period === 'week' ? 15 : 3, `Habit kept: ${k.name}`);
  return ev.sort((a, b) => b.at.localeCompare(a.at));
}

/** Routines that were completed, per period (counted from the periods that have any ticks). */
function finishedRoutines(): Array<{ routine: RoutineId; period: string; at: string }> {
  const out: Array<{ routine: RoutineId; period: string; at: string }> = [];
  const seen = all<{ routine: RoutineId; period: string; at: string }>(
    'SELECT i.routine, c.period, MAX(c.done_at) AS at FROM routine_check c JOIN routine_item i ON i.id = c.item_id GROUP BY i.routine, c.period');
  for (const s of seen) {
    const items = routineItems(s.routine, s.period);
    if (items.length && items.every((i) => i.done)) out.push(s);
  }
  return out;
}

// ---------------------------------------------------------------- badges

interface BadgeDef { id: string; name: string; emoji: string; how: string; test: (c: Counts) => boolean }
interface Counts { habitBestDay: number; habitBestWeek: number; loggedDays: number; proteinDays: number; phasesDone: number; cooks: number; recipes: number; frozen: number; mealWeeks: number; workouts: number; prs: number; gymStreak: number; missions: number; focusMin: number; plans: number; broadcasts: number; visualisations: number; reviews: number; journals: number; bestBedStreak: number; weekReviews: number; profile: boolean; windDowns: number; mornings: number; level: number; goalsWithScene: number }

const BADGES: BadgeDef[] = [
  { id: 'first-mission', name: 'Mission accepted', emoji: '🕵️', how: 'Finish your first mission', test: (c) => c.missions >= 1 },
  { id: 'missions-100', name: 'Centurion', emoji: '💯', how: 'Finish 100 missions', test: (c) => c.missions >= 100 },
  { id: 'undercover-10h', name: 'Ghost agent', emoji: '🕶️', how: '10 hours undercover', test: (c) => c.focusMin >= 600 },
  { id: 'undercover-50h', name: 'Deep cover', emoji: '🥷', how: '50 hours undercover', test: (c) => c.focusMin >= 3000 },
  { id: 'first-plan', name: 'Timekeeper', emoji: '🕰️', how: 'Plan a day at the Clock Tower', test: (c) => c.plans >= 1 },
  { id: 'plans-30', name: 'Master of time', emoji: '⏳', how: 'Plan 30 days', test: (c) => c.plans >= 30 },
  { id: 'first-broadcast', name: 'Tuned in', emoji: '📺', how: 'Listen to a morning broadcast', test: (c) => c.broadcasts >= 1 },
  { id: 'broadcasts-30', name: "Anchor's favourite", emoji: '🎙️', how: 'Listen to 30 broadcasts', test: (c) => c.broadcasts >= 30 },
  { id: 'first-vis', name: 'Dream walker', emoji: '🌌', how: 'Fall asleep to a visualisation', test: (c) => c.visualisations >= 1 },
  { id: 'vis-30', name: 'Wish fulfilled', emoji: '💫', how: '30 nights of visualisations', test: (c) => c.visualisations >= 30 },
  { id: 'bed-7', name: 'Sleeping beauty', emoji: '👑', how: '7 nights in a row in bed on time', test: (c) => c.bestBedStreak >= 7 },
  { id: 'bed-30', name: 'Dream schedule', emoji: '🌙', how: '30 nights in a row in bed on time', test: (c) => c.bestBedStreak >= 30 },
  { id: 'reviews-7', name: 'Reflective', emoji: '📝', how: 'Review 7 days', test: (c) => c.reviews >= 7 },
  { id: 'journal-10', name: 'Dear diary', emoji: '📓', how: 'Journal on 10 days', test: (c) => c.journals >= 10 },
  { id: 'dream-profile', name: 'Dream life written', emoji: '🏛️', how: 'Write your Dream Life Profile', test: (c) => c.profile },
  { id: 'scenes-3', name: 'Scene setter', emoji: '🎬', how: 'Give 3 goals a scene', test: (c) => c.goalsWithScene >= 3 },
  { id: 'first-week-review', name: 'Sunday reset', emoji: '🗓️', how: 'Do your first Sunday review', test: (c) => c.weekReviews >= 1 },
  { id: 'sprint-12', name: 'Sprint finisher', emoji: '🏁', how: 'Review all 12 weeks of a sprint', test: (c) => c.weekReviews >= 12 },
  { id: 'winddown-7', name: 'Wind-down queen', emoji: '🛁', how: 'Finish the wind-down routine 7 times', test: (c) => c.windDowns >= 7 },
  { id: 'morning-7', name: 'Early bird', emoji: '🌅', how: 'Finish the morning routine 7 times', test: (c) => c.mornings >= 7 },
  { id: 'first-workout', name: 'First rep', emoji: '🏋🏾‍♀️', how: 'Log your first workout', test: (c) => c.workouts >= 1 },
  { id: 'workouts-25', name: 'Gym regular', emoji: '💪', how: 'Log 25 workouts', test: (c) => c.workouts >= 25 },
  { id: 'workouts-100', name: 'Iron Anna', emoji: '🦾', how: 'Log 100 workouts', test: (c) => c.workouts >= 100 },
  { id: 'prs-10', name: 'PR machine', emoji: '🏆', how: 'Set 10 personal bests', test: (c) => c.prs >= 10 },
  { id: 'gym-streak-4', name: 'Consistency queen', emoji: '🔥', how: 'Hit your weekly workout target 4 weeks in a row', test: (c) => c.gymStreak >= 4 },
  { id: 'gym-streak-12', name: 'Unstoppable', emoji: '⚡', how: 'Hit your weekly workout target 12 weeks in a row', test: (c) => c.gymStreak >= 12 },
  { id: 'first-cook', name: 'Kitchen debut', emoji: '🍳', how: 'Batch cook your first recipe', test: (c) => c.cooks >= 1 },
  { id: 'cooks-20', name: 'Batch queen', emoji: '🥘', how: 'Batch cook 20 times', test: (c) => c.cooks >= 20 },
  { id: 'recipes-10', name: 'Recipe collector', emoji: '📖', how: 'Save 10 recipes', test: (c) => c.recipes >= 10 },
  { id: 'frozen-20', name: 'Freezer stocked', emoji: '🧊', how: 'Freeze 20 extra portions', test: (c) => c.frozen >= 20 },
  { id: 'meal-weeks-4', name: 'Menu maestro', emoji: '🍽️', how: 'Plan 4 weeks of meals', test: (c) => c.mealWeeks >= 4 },
  { id: 'habit-7', name: 'Green thumb', emoji: '🌿', how: 'Keep a daily habit 7 days in a row', test: (c) => c.habitBestDay >= 7 },
  { id: 'habit-30', name: 'In full bloom', emoji: '🌸', how: 'Keep a daily habit 30 days in a row', test: (c) => c.habitBestDay >= 30 },
  { id: 'habit-weeks-8', name: 'Evergreen', emoji: '🌲', how: 'Keep a weekly habit 8 weeks in a row', test: (c) => c.habitBestWeek >= 8 },
  { id: 'diary-7', name: 'Food diary', emoji: '📒', how: 'Log 7 full days of food', test: (c) => c.loggedDays >= 7 },
  { id: 'diary-30', name: 'Mindful eater', emoji: '🥗', how: 'Log 30 full days of food', test: (c) => c.loggedDays >= 30 },
  { id: 'protein-14', name: 'Protein queen', emoji: '🥚', how: 'Hit your protein target on 14 days', test: (c) => c.proteinDays >= 14 },
  { id: 'phase-done', name: 'Phase complete', emoji: '🏅', how: 'Finish a cut or bulk', test: (c) => c.phasesDone >= 1 },
  { id: 'level-5', name: 'Rising star', emoji: '⭐', how: 'Reach level 5', test: (c) => c.level >= 5 },
  { id: 'level-10', name: 'City icon', emoji: '🌟', how: 'Reach level 10', test: (c) => c.level >= 10 },
  { id: 'level-20', name: 'Mayor of MiniAnnapolis', emoji: '👸🏾', how: 'Reach level 20', test: (c) => c.level >= 20 },
];
const BADGE_SPARKLES = 25;

function counts(level: number): Counts {
  const n = (sql: string) => (db.prepare(sql).get() as { n: number }).n;
  const { bedtime } = times(bedroomSettings());
  const bed = noonClock(toMin(bedtime));
  // Best run of consecutive on-time nights.
  const nights = all<{ night: string; in_bed_at: string }>('SELECT night, in_bed_at FROM sleep_log ORDER BY night');
  let best = 0, run = 0, prev: string | null = null;
  for (const s of nights) {
    const d = new Date(s.in_bed_at);
    const ok = noonClock(d.getHours() * 60 + d.getMinutes()) <= bed + 15;
    const next = prev && new Date(new Date(`${prev}T12:00:00`).getTime() + 864e5).toISOString().slice(0, 10) === s.night;
    run = ok ? (next ? run + 1 : 1) : 0;
    best = Math.max(best, run);
    prev = s.night;
  }
  const fin = finishedRoutines();
  const gym = gymActivity();
  const chef = chefActivity();
  const bod = bodyActivity();
  const garden = gardenActivity();
  return {
    habitBestDay: garden.bestDay,
    habitBestWeek: garden.bestWeek,
    loggedDays: bod.logged.length,
    proteinDays: bod.proteinDays.length,
    phasesDone: bod.phasesDone.length,
    cooks: chef.cooks.length,
    recipes: chef.recipes.length,
    frozen: chef.frozen,
    mealWeeks: chef.weeks.length,
    workouts: gym.workouts.length,
    prs: gym.prs.length,
    gymStreak: gym.bestStreak,
    missions: n('SELECT COUNT(*) AS n FROM mission WHERE done = 1 AND dropped = 0'),
    focusMin: n("SELECT COALESCE(SUM(ROUND((julianday(ended_at) - julianday(started_at)) * 1440)), 0) AS n FROM focus_session WHERE ended_at IS NOT NULL"),
    plans: n('SELECT COUNT(*) AS n FROM day_plan WHERE planned_at IS NOT NULL'),
    broadcasts: n("SELECT COUNT(*) AS n FROM activity WHERE kind = 'broadcast'"),
    visualisations: n("SELECT COUNT(*) AS n FROM activity WHERE kind = 'visualisation'"),
    reviews: n('SELECT COUNT(*) AS n FROM day_review WHERE done_at IS NOT NULL'),
    journals: n("SELECT COUNT(*) AS n FROM day_review WHERE TRIM(journal) <> ''"),
    bestBedStreak: best,
    weekReviews: n('SELECT COUNT(*) AS n FROM week_review'),
    profile: !!getProfile().updatedAt,
    windDowns: fin.filter((f) => f.routine === 'winddown').length,
    mornings: fin.filter((f) => f.routine === 'morning').length,
    level,
    goalsWithScene: n("SELECT COUNT(*) AS n FROM goal WHERE TRIM(scene) <> ''"),
  };
}

// ---------------------------------------------------------------- the profile

export function profile(): Profile {
  const ev = events();
  const xp = ev.reduce((n, e) => n + e.xp, 0);
  const lv = levelFor(xp);
  const bySkill = new Map<SkillId, number>();
  for (const e of ev) bySkill.set(e.skill, (bySkill.get(e.skill) ?? 0) + e.xp);
  const earned = new Map(all<{ id: string; earned_at: string }>('SELECT id, earned_at FROM badge').map((b) => [b.id, b.earned_at]));
  const badges: Badge[] = BADGES.map((b) => ({ id: b.id, name: b.name, emoji: b.emoji, how: b.how, earnedAt: earned.get(b.id) ?? null }));
  const spent = getDoc<number>('sparkles_spent', 0);
  const today = localDate();
  return {
    xp,
    ...lv,
    skills: (Object.keys(SKILLS) as SkillId[]).map((id) => { const x = bySkill.get(id) ?? 0; return { id, xp: x, ...levelFor(x, 50) }; }),
    sparkles: Math.floor(xp / 10) + earned.size * BADGE_SPARKLES - spent,
    badges,
    recent: ev.slice(0, 25),
    today: ev.filter((e) => localDate(new Date(e.at)) === today).reduce((n, e) => n + e.xp, 0),
  };
}

/** Award new badges and celebrate level-ups. The very first run just records where she is, quietly. */
export function checkProgress() {
  const p = profile();
  const first = !getDoc<boolean>('xp_initialised', false);
  const c = counts(p.level);
  const note = (text: string) => db.prepare("INSERT INTO notification (kind, building_id, text) VALUES ('plane', NULL, ?)").run(text);
  const ins = db.prepare('INSERT OR IGNORE INTO badge (id, earned_at) VALUES (?, ?)');
  for (const b of BADGES) {
    if (p.badges.find((x) => x.id === b.id)?.earnedAt || !b.test(c)) continue;
    ins.run(b.id, new Date().toISOString());
    if (!first) note(`Badge unlocked: ${b.emoji} ${b.name} (+${BADGE_SPARKLES} ✨)`);
  }
  const last = getDoc<number>('last_level', 0);
  if (p.level > last) {
    if (!first && last > 0) {
      const opened = (Object.keys(UNLOCK_LEVEL) as BuildingId[]).filter((id) => BUILT.includes(id) && UNLOCK_LEVEL[id] > last && UNLOCK_LEVEL[id] <= p.level).map((id) => BUILDINGS[id].name);
      note(`Level up! You're Lv ${p.level} ✨${opened.length ? ` Unlocked: ${opened.join(', ')}` : ''}`);
    }
    setDoc('last_level', p.level);
  }
  if (first) setDoc('xp_initialised', true);
}
