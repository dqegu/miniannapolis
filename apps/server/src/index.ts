import './env.ts';
import { serve } from '@hono/node-server';
import { Hono, type Context } from 'hono';
import { cors } from 'hono/cors';
import type { DayPlan, MANotification, NewCalendarEvent, NewFriend } from '@ma/shared';
import { db } from './db.ts';
import { createICloudEvent, deleteICloudEvent, icloudConfigured } from './calendar/icloud.ts';
import { getCalendar, startCalendarSync, syncCalendars } from './calendar/sync.ts';
import { getPlan, planStats, savePlan } from './plans.ts';
import * as th from './townhall.ts';
import { draftProfile, questIsEmpty } from './quest.ts';
import { aiErrorMessage, usageSummary } from './ai.ts';
import { getRadio, setRadioPlaylist } from './radio.ts';
import { createFriend, deleteFriend, listFriends, updateFriend } from './friends.ts';
import { readFileSync } from 'node:fs';
import * as hq from './hq.ts';
import * as news from './news.ts';
import * as voice from './voice.ts';
import * as bedroom from './bedroom.ts';
import * as routines from './routines.ts';
import * as xp from './xp.ts';
import * as gym from './gym.ts';
import * as kitchen from './kitchen.ts';
import * as diary from './diary.ts';
import * as body_ from './body.ts';
import * as garden from './habits.ts';

const app = new Hono();
app.use('/api/*', cors());

app.get('/api/health', (c) => c.json({ ok: true, time: new Date().toISOString() }));

app.get('/api/notifications', (c) => {
  const rows = db
    .prepare('SELECT id, kind, building_id, text, created_at, seen FROM notification WHERE seen = 0 ORDER BY id')
    .all() as Array<{ id: number; kind: MANotification['kind']; building_id: string | null; text: string; created_at: string; seen: number }>;
  const out: MANotification[] = rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    buildingId: r.building_id as MANotification['buildingId'],
    text: r.text,
    createdAt: r.created_at,
    seen: r.seen === 1,
  }));
  return c.json(out);
});

app.post('/api/notifications/:id/seen', (c) => {
  db.prepare('UPDATE notification SET seen = 1 WHERE id = ?').run(Number(c.req.param('id')));
  return c.json({ ok: true });
});

// ---------------------------------------------------------------- Clock Tower: calendar

const isDate = (s: string) => /^\d{4}-\d{2}-\d{2}$/.test(s);

app.get('/api/calendar', async (c) => {
  const from = new Date(c.req.query('from') ?? Date.now());
  const to = new Date(c.req.query('to') ?? Date.now() + 864e5);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return c.json({ error: 'Bad from/to' }, 400);
  return c.json(await getCalendar(from, to));
});

app.post('/api/calendar/sync', async (c) => {
  await syncCalendars();
  return c.json({ ok: true });
});

app.post('/api/calendar/events', async (c) => {
  if (!icloudConfigured()) return c.json({ error: 'iCloud is not connected' }, 400);
  const b = (await c.req.json()) as NewCalendarEvent;
  if (!b.title?.trim() || !b.start || !b.end) return c.json({ error: 'title, start and end are required' }, 400);
  try {
    await createICloudEvent(b.title.trim(), b.start, b.end, !!b.allDay);
    await syncCalendars();
    return c.json({ ok: true });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : 'Failed' }, 502);
  }
});

app.delete('/api/calendar/events', async (c) => {
  const href = c.req.query('href');
  if (!href?.startsWith('https://')) return c.json({ error: 'href required' }, 400);
  try {
    await deleteICloudEvent(href);
    await syncCalendars();
    return c.json({ ok: true });
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : 'Failed' }, 502);
  }
});

// ---------------------------------------------------------------- Clock Tower: daily plans

app.get('/api/plans/stats', (c) => c.json(planStats()));

app.get('/api/plans/:date', (c) => {
  const date = c.req.param('date');
  return isDate(date) ? c.json(getPlan(date)) : c.json({ error: 'Bad date' }, 400);
});

app.put('/api/plans/:date', async (c) => {
  const date = c.req.param('date');
  if (!isDate(date)) return c.json({ error: 'Bad date' }, 400);
  const body = (await c.req.json()) as Partial<DayPlan> & { ritual?: boolean };
  return c.json(savePlan(date, body, !!body.ritual));
});

// ---------------------------------------------------------------- Town Hall: dream life, goals, sprints

const id = (v: string) => Number(v) || 0;
const fail = (e: unknown) => ({ error: e instanceof Error ? e.message : 'Failed' });

// ---------------------------------------------------------------- Radio Station

app.get('/api/radio', (c) => c.json(getRadio()));
app.put('/api/radio/playlist', async (c) => {
  const { link } = (await c.req.json()) as { link?: string };
  try {
    return c.json(await setRadioPlaylist(String(link ?? '')));
  } catch (e) {
    return c.json({ error: e instanceof Error ? e.message : String(e) }, 400);
  }
});

// ---------------------------------------------------------------- Friends

const friendRoute = (fn: () => unknown) => {
  try {
    return { ok: true as const, body: fn() };
  } catch (e) {
    return { ok: false as const, body: { error: e instanceof Error ? e.message : String(e) } };
  }
};
app.get('/api/friends', (c) => c.json(listFriends()));
app.post('/api/friends', async (c) => {
  const input = (await c.req.json()) as Partial<NewFriend>;
  const r = friendRoute(() => createFriend(input));
  return c.json(r.body, r.ok ? 200 : 400);
});
app.put('/api/friends/:id', async (c) => {
  const input = (await c.req.json()) as Partial<NewFriend>;
  const r = friendRoute(() => updateFriend(c.req.param('id'), input));
  return c.json(r.body, r.ok ? 200 : 400);
});
app.delete('/api/friends/:id', (c) => {
  deleteFriend(c.req.param('id'));
  return c.json({ ok: true });
});

app.get('/api/townhall', (c) => c.json(th.townHallState()));
app.put('/api/townhall/profile', async (c) => c.json(th.saveProfile(await c.req.json())));
app.put('/api/townhall/quest/:step', async (c) => c.json(th.saveQuestStep(c.req.param('step'), await c.req.json())));
app.post('/api/townhall/quest/draft', async (c) => {
  const quest = th.getQuest();
  if (questIsEmpty(quest)) return c.json({ error: 'Answer at least one Discovery Quest session first' }, 400);
  try {
    return c.json(await draftProfile(quest, th.getProfile(), th.listGoals()));
  } catch (e) {
    return c.json({ error: aiErrorMessage(e) }, 502);
  }
});

app.post('/api/goals', async (c) => {
  try { return c.json(th.createGoal(await c.req.json())); } catch (e) { return c.json(fail(e), 400); }
});
app.put('/api/goals/:id', async (c) => {
  const g = th.updateGoal(id(c.req.param('id')), await c.req.json());
  return g ? c.json(g) : c.json({ error: 'No such goal' }, 404);
});
app.delete('/api/goals/:id', (c) => { th.deleteGoal(id(c.req.param('id'))); return c.json({ ok: true }); });

app.post('/api/sprints', async (c) => {
  const b = (await c.req.json()) as { start: string; goalIds: number[] };
  try { return c.json(th.createSprint(b.start, b.goalIds ?? [])); } catch (e) { return c.json(fail(e), 400); }
});
app.put('/api/sprints/:id', async (c) => {
  try {
    const s = th.updateSprint(id(c.req.param('id')), await c.req.json());
    return s ? c.json(s) : c.json({ error: 'No such sprint' }, 404);
  } catch (e) { return c.json(fail(e), 400); }
});

app.post('/api/actions', async (c) => {
  try { return c.json(th.createAction(await c.req.json())); } catch (e) { return c.json(fail(e), 400); }
});
app.put('/api/actions/:id', async (c) => {
  const a = th.updateAction(id(c.req.param('id')), await c.req.json());
  return a ? c.json(a) : c.json({ error: 'No such action' }, 404);
});
app.delete('/api/actions/:id', (c) => { th.deleteAction(id(c.req.param('id'))); return c.json({ ok: true }); });

app.put('/api/reviews/:sprint/:week', async (c) =>
  c.json(th.saveReview(id(c.req.param('sprint')), id(c.req.param('week')), await c.req.json())),
);

// ---------------------------------------------------------------- HQ: missions, going undercover, quick capture

const hqRoute = async (c: Context, fn: () => unknown | Promise<unknown>) => {
  try {
    return c.json((await fn()) ?? { ok: true });
  } catch (e) {
    return c.json(fail(e), 400);
  }
};
app.get('/api/hq', (c) => {
  const date = c.req.query('date');
  return c.json(hq.hqState(date && isDate(date) ? date : undefined));
});
app.get('/api/hq/session', (c) => c.json(hq.sessionState()));
app.post('/api/hq/session', async (c) => hqRoute(c, async () => hq.startSession(await c.req.json())));
app.delete('/api/hq/session', (c) => hqRoute(c, () => hq.stopSession()));
app.post('/api/missions', async (c) => hqRoute(c, async () => hq.createMission(await c.req.json())));
app.post('/api/missions/reorder', async (c) => hqRoute(c, async () => hq.reorderMissions(((await c.req.json()) as { ids?: number[] }).ids ?? [])));
app.put('/api/missions/:id', async (c) => {
  const m = hq.updateMission(id(c.req.param('id')), await c.req.json());
  return m ? c.json(m) : c.json({ error: 'No such mission' }, 404);
});
app.delete('/api/missions/:id', (c) => hqRoute(c, () => hq.deleteMission(id(c.req.param('id')))));
app.post('/api/missions/:id/rollover', async (c) => hqRoute(c, async () => {
  const { to } = (await c.req.json()) as { to?: string };
  if (to !== 'today' && to !== 'sprint' && to !== 'drop') throw new Error('Roll over to today, the sprint, or drop it');
  return hq.rollover(id(c.req.param('id')), to);
}));
app.put('/api/hq/settings', async (c) => hqRoute(c, async () => hq.saveSettings(await c.req.json())));
app.post('/api/hq/shortcut-test', async (c) => hqRoute(c, async () => {
  const { which } = (await c.req.json()) as { which?: string };
  const s = hq.getSettings();
  await hq.runShortcut(which === 'off' ? s.offShortcut : s.onShortcut);
}));
app.get('/api/hq/inbox', (c) => c.json(hq.listInbox()));
app.post('/api/hq/inbox', async (c) => hqRoute(c, async () => hq.captureText(((await c.req.json()) as { text?: string }).text)));
app.post('/api/hq/inbox/voice', async (c) => hqRoute(c, async () => {
  const buf = new Uint8Array(await c.req.arrayBuffer());
  return hq.captureVoice(buf, c.req.header('content-type') ?? '', c.req.query('text') ?? '');
}));
app.put('/api/hq/inbox/:id', async (c) => hqRoute(c, async () => hq.updateCapture(id(c.req.param('id')), ((await c.req.json()) as { text?: string }).text)));
app.delete('/api/hq/inbox/:id', (c) => hqRoute(c, () => hq.deleteCapture(id(c.req.param('id')))));
app.post('/api/hq/inbox/:id/mission', (c) => hqRoute(c, () => hq.captureToMission(id(c.req.param('id')))));
app.get('/api/hq/voice/:file', (c) => {
  const p = hq.voicePath(c.req.param('file'));
  if (!p) return c.json({ error: 'Not found' }, 404);
  const ext = p.split('.').pop();
  const type = ext === 'm4a' ? 'audio/mp4' : ext === 'ogg' ? 'audio/ogg' : ext === 'wav' ? 'audio/wav' : 'audio/webm';
  return c.body(readFileSync(p), 200, { 'Content-Type': type, 'Cache-Control': 'private, max-age=86400' });
});

// ---------------------------------------------------------------- News Studio

app.get('/api/news', async (c) => c.json(await news.newsState()));
app.get('/api/news/:date', (c) => {
  const date = c.req.param('date');
  if (!isDate(date)) return c.json({ error: 'Bad date' }, 400);
  const e = news.getEpisode(date);
  return e ? c.json(e) : c.json({ error: 'No broadcast for that day' }, 404);
});
app.post('/api/news/generate', (c) => hqRoute(c, () => news.generate()));
app.put('/api/news/settings', async (c) => hqRoute(c, async () => news.saveSettings(await c.req.json())));
app.post('/api/news/preview', async (c) => hqRoute(c, async () => {
  const b = (await c.req.json()) as { engine?: 'anna' | 'mac'; voice?: string; rate?: number };
  return { audio: await news.previewVoice({ engine: b.engine, voice: b.voice, rate: Number(b.rate) || undefined }) };
}));
app.post('/api/news/vote', async (c) => hqRoute(c, async () => {
  const b = (await c.req.json()) as { storyId?: string; vote?: number };
  news.vote(String(b.storyId ?? ''), Number(b.vote));
}));
app.post('/api/voice/sample', async (c) => hqRoute(c, async () => {
  const buf = new Uint8Array(await c.req.arrayBuffer());
  if (buf.byteLength > 20 * 1024 * 1024) throw new Error('That recording is too long');
  return voice.saveSample(buf, c.req.query('text') ?? '');
}));
app.delete('/api/voice/sample', (c) => hqRoute(c, () => voice.deleteSample()));
app.get('/api/voice/sample', (c) => {
  if (!voice.getProfile()) return c.json({ error: 'No sample yet' }, 404);
  return c.body(readFileSync(voice.SAMPLE), 200, { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store' });
});
/** Serve an m4a with range support, so phones can seek and play in the background. */
const sendAudio = (c: Context, p: string | null) => {
  if (!p) return c.json({ error: 'Not found' }, 404);
  const buf = readFileSync(p);
  const range = /bytes=(\d*)-(\d*)/.exec(c.req.header('range') ?? '');
  if (range) {
    const start = range[1] ? Number(range[1]) : 0;
    const end = range[2] ? Math.min(Number(range[2]), buf.length - 1) : buf.length - 1;
    return c.body(buf.subarray(start, end + 1), 206, { 'Content-Type': 'audio/mp4', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${buf.length}`, 'Content-Length': String(end - start + 1) });
  }
  return c.body(buf, 200, { 'Content-Type': 'audio/mp4', 'Accept-Ranges': 'bytes', 'Content-Length': String(buf.length) });
};
app.get('/api/news/audio/:file', (c) => sendAudio(c, news.audioPath(c.req.param('file'))));

// ---------------------------------------------------------------- Bedroom

app.get('/api/bedroom', (c) => c.json(bedroom.bedroomState()));
app.put('/api/bedroom/review/:date', async (c) => hqRoute(c, async () => {
  const date = c.req.param('date');
  if (!isDate(date)) throw new Error('Bad date');
  return bedroom.saveReview(date, await c.req.json());
}));
app.post('/api/bedroom/review/:date/reflect', (c) => hqRoute(c, () => {
  const date = c.req.param('date');
  if (!isDate(date)) throw new Error('Bad date');
  return bedroom.reflect(date);
}));
app.post('/api/bedroom/review/:date/move/:id', (c) => hqRoute(c, () => {
  const date = c.req.param('date');
  if (!isDate(date)) throw new Error('Bad date');
  bedroom.moveToTomorrow(date, Number(c.req.param('id')));
}));
app.post('/api/bedroom/visualisation', async (c) => hqRoute(c, async () => {
  const b = (await c.req.json().catch(() => ({}))) as { theme?: string };
  return bedroom.generateVisualisation(undefined, typeof b.theme === 'string' ? b.theme : undefined);
}));
app.get('/api/bedroom/visualisation/:date', (c) => {
  const date = c.req.param('date');
  const v = isDate(date) ? bedroom.getVisualisation(date) : null;
  return v ? c.json(v) : c.json({ error: 'Not found' }, 404);
});
app.put('/api/bedroom/settings', async (c) => hqRoute(c, async () => bedroom.saveSettings(await c.req.json())));
app.post('/api/bedroom/in-bed', (c) => hqRoute(c, () => bedroom.inBed()));
app.delete('/api/bedroom/in-bed', (c) => hqRoute(c, () => bedroom.undoInBed()));
app.post('/api/bedroom/shortcut/:which', (c) => hqRoute(c, () => bedroom.testShortcut(c.req.param('which') === 'off' ? 'off' : 'on')));
app.get('/api/bedroom/audio/:file', (c) => sendAudio(c, bedroom.audioPath(c.req.param('file'))));

// ---------------------------------------------------------------- 🔔 routines & notifications, levels

app.get('/api/routines', (c) => c.json(routines.notificationsState()));
app.post('/api/routines/check', async (c) => hqRoute(c, async () => {
  const b = (await c.req.json()) as { itemId?: number; done?: boolean };
  routines.check(Number(b.itemId), !!b.done);
  xp.checkProgress();
}));
app.post('/api/routines/items', async (c) => hqRoute(c, async () => {
  const b = (await c.req.json()) as { routine?: string; title?: string };
  routines.addItem(b.routine, b.title);
}));
app.put('/api/routines/items/:id', async (c) => hqRoute(c, async () => routines.renameItem(id(c.req.param('id')), ((await c.req.json()) as { title?: string }).title)));
app.post('/api/routines/items/:id/move', async (c) => hqRoute(c, async () => routines.moveItem(id(c.req.param('id')), ((await c.req.json()) as { dir?: number }).dir === -1 ? -1 : 1)));
app.delete('/api/routines/items/:id', (c) => hqRoute(c, () => routines.deleteItem(id(c.req.param('id')))));
app.post('/api/notifications/seen-all', (c) => hqRoute(c, () => { db.prepare('UPDATE notification SET seen = 1 WHERE seen = 0').run(); }));
app.post('/api/activity', async (c) => hqRoute(c, async () => {
  const b = (await c.req.json()) as { kind?: string; ref?: string };
  routines.logActivity(String(b.kind), String(b.ref));
  xp.checkProgress();
}));
app.get('/api/profile', (c) => c.json(xp.profile()));
app.get('/api/claude-usage', (c) => c.json({
  ...usageSummary(),
  autoNews: news.getSettings().auto,
  autoVisualise: bedroom.getSettings().autoVisualise,
}));

// ---------------------------------------------------------------- Gym

type Body = Record<string, unknown>;
const body = async (c: Context) => ((await c.req.json().catch(() => ({}))) ?? {}) as Body;
app.get('/api/gym', (c) => c.json(gym.gymState()));
app.put('/api/gym/settings', async (c) => hqRoute(c, async () => gym.saveSettings(await body(c))));
app.post('/api/gym/exercises', async (c) => hqRoute(c, async () => gym.createExercise(await body(c))));
app.put('/api/gym/exercises/:id', async (c) => hqRoute(c, async () => gym.updateExercise(id(c.req.param('id')), await body(c))));
app.post('/api/gym/templates', async (c) => hqRoute(c, async () => gym.saveTemplate(null, await body(c))));
app.put('/api/gym/templates/:id', async (c) => hqRoute(c, async () => gym.saveTemplate(id(c.req.param('id')), await body(c))));
app.delete('/api/gym/templates/:id', (c) => hqRoute(c, () => gym.deleteTemplate(id(c.req.param('id')))));
app.post('/api/gym/workouts', async (c) => hqRoute(c, async () => gym.startWorkout(await body(c))));
app.post('/api/gym/workouts/quick', async (c) => hqRoute(c, async () => { const w = gym.logQuick(await body(c)); xp.checkProgress(); return w; }));
app.get('/api/gym/workouts/:id', (c) => hqRoute(c, () => gym.getWorkout(id(c.req.param('id')))));
app.put('/api/gym/workouts/:id', async (c) => hqRoute(c, async () => gym.updateWorkout(id(c.req.param('id')), await body(c))));
app.delete('/api/gym/workouts/:id', (c) => hqRoute(c, () => { gym.deleteWorkout(id(c.req.param('id'))); }));
app.post('/api/gym/workouts/:id/finish', (c) => hqRoute(c, () => { const w = gym.finishWorkout(id(c.req.param('id'))); xp.checkProgress(); return w; }));
app.post('/api/gym/workouts/:id/discard', (c) => hqRoute(c, () => gym.discardWorkout(id(c.req.param('id')))));
app.post('/api/gym/workouts/:id/template', async (c) => hqRoute(c, async () => gym.templateFromWorkout(id(c.req.param('id')), (await body(c)).name)));
app.post('/api/gym/workouts/:id/exercises', async (c) => hqRoute(c, async () => gym.addExerciseToWorkout(id(c.req.param('id')), await body(c))));
app.delete('/api/gym/workouts/:id/exercises/:eid', (c) => hqRoute(c, () => gym.removeExerciseFromWorkout(id(c.req.param('id')), id(c.req.param('eid')))));
app.post('/api/gym/workouts/:id/exercises/:eid/sets', (c) => hqRoute(c, () => gym.addSet(id(c.req.param('id')), id(c.req.param('eid')))));
app.put('/api/gym/sets/:id', async (c) => hqRoute(c, async () => gym.updateSet(id(c.req.param('id')), await body(c))));
app.delete('/api/gym/sets/:id', (c) => hqRoute(c, () => gym.deleteSet(id(c.req.param('id')))));
app.post('/api/gym/garmin/connect', (c) => hqRoute(c, () => gym.garminConnect()));
app.post('/api/gym/garmin/code', async (c) => hqRoute(c, async () => gym.garminCode((await body(c)).code)));
app.post('/api/gym/garmin/sync', (c) => hqRoute(c, async () => { const s = await gym.garminSync(); xp.checkProgress(); return s; }));
app.delete('/api/gym/garmin', (c) => hqRoute(c, () => gym.garminDisconnect()));

// ---------------------------------------------------------------- Restaurant + Market

const wk = (c: Context) => c.req.query('week') ?? undefined;
app.get('/api/kitchen', (c) => c.json(kitchen.kitchenState(wk(c))));
app.put('/api/kitchen/settings', async (c) => hqRoute(c, async () => kitchen.saveSettings(await body(c))));
app.post('/api/kitchen/recipes', async (c) => hqRoute(c, async () => { const r = kitchen.saveRecipe(null, await body(c)); xp.checkProgress(); return r; }));
app.post('/api/kitchen/recipes/import', async (c) => hqRoute(c, async () => { const r = await kitchen.importRecipe((await body(c)).url); xp.checkProgress(); return r; }));
app.get('/api/kitchen/recipes/:id', (c) => hqRoute(c, () => kitchen.getRecipe(id(c.req.param('id')))));
app.put('/api/kitchen/recipes/:id', async (c) => hqRoute(c, async () => kitchen.saveRecipe(id(c.req.param('id')), await body(c))));
app.delete('/api/kitchen/recipes/:id', (c) => hqRoute(c, () => kitchen.deleteRecipe(id(c.req.param('id')))));
app.post('/api/kitchen/recipes/:id/rate', async (c) => hqRoute(c, async () => { const r = kitchen.rateRecipe(id(c.req.param('id')), await body(c)); xp.checkProgress(); return r; }));
app.delete('/api/kitchen/ratings/:id', (c) => hqRoute(c, () => kitchen.deleteRating(id(c.req.param('id')))));
app.put('/api/kitchen/ingredients/:id', async (c) => hqRoute(c, async () => kitchen.updateIngredient(id(c.req.param('id')), await body(c))));
app.put('/api/kitchen/foods', async (c) => hqRoute(c, async () => kitchen.saveFood(await body(c))));
app.post('/api/kitchen/foods/retry', async (c) => hqRoute(c, async () => kitchen.retryFood(String((await body(c)).key ?? ''))));
app.put('/api/kitchen/plan/:date/:slot', async (c) => hqRoute(c, async () => { kitchen.setSlot(c.req.param('date'), c.req.param('slot'), await body(c)); xp.checkProgress(); }));
app.post('/api/kitchen/plan/:date/:slot/eaten', async (c) => hqRoute(c, async () => kitchen.setEaten(c.req.param('date'), c.req.param('slot'), !!(await body(c)).eaten)));
app.post('/api/kitchen/plan/copy', async (c) => hqRoute(c, async () => { const b = await body(c); kitchen.copyWeek(String(b.from), String(b.to)); }));
app.put('/api/kitchen/cook/:week/:rid', async (c) => hqRoute(c, async () => kitchen.setExtra(c.req.param('week'), id(c.req.param('rid')), (await body(c)).extra)));
app.post('/api/kitchen/cook/:week/:rid', async (c) => hqRoute(c, async () => { kitchen.markCooked(c.req.param('week'), id(c.req.param('rid')), await body(c)); xp.checkProgress(); }));
app.delete('/api/kitchen/cook/:week/:rid', (c) => hqRoute(c, () => kitchen.undoCooked(c.req.param('week'), id(c.req.param('rid')))));
app.post('/api/kitchen/freezer', async (c) => hqRoute(c, async () => kitchen.addFreezer(await body(c))));
app.put('/api/kitchen/freezer/:id', async (c) => hqRoute(c, async () => kitchen.updateFreezer(id(c.req.param('id')), await body(c))));
app.delete('/api/kitchen/freezer/:id', (c) => hqRoute(c, () => kitchen.deleteFreezer(id(c.req.param('id')))));
// ---------------------------------------------------------------- Food diary, body and goals

app.get('/api/diary', (c) => hqRoute(c, () => diary.diaryDay(c.req.query('date') ?? undefined)));
app.post('/api/diary', async (c) => hqRoute(c, async () => { const d = await diary.addEntry(await body(c)); xp.checkProgress(); return d; }));
app.put('/api/diary/:id', async (c) => hqRoute(c, async () => diary.updateEntry(id(c.req.param('id')), await body(c))));
app.delete('/api/diary/:id', (c) => hqRoute(c, () => diary.deleteEntry(id(c.req.param('id')))));
app.post('/api/diary/copy', async (c) => hqRoute(c, async () => { const b = await body(c); return diary.copyMeal(String(b.from), String(b.to), b.meal); }));
app.post('/api/diary/complete', async (c) => hqRoute(c, async () => { const b = await body(c); body_.setComplete(String(b.date), b.complete === null ? null : !!b.complete); xp.checkProgress(); }));
app.get('/api/foods/recent', (c) => hqRoute(c, () => diary.recentFoods(c.req.query('meal'))));
app.get('/api/foods/search', (c) => hqRoute(c, () => diary.searchLocal(c.req.query('q'))));
app.get('/api/foods/online', (c) => hqRoute(c, () => diary.searchOnline(c.req.query('q'))));
app.get('/api/foods/barcode/:code', (c) => hqRoute(c, () => diary.barcode(c.req.param('code'))));
app.get('/api/garden', (c) => hqRoute(c, () => garden.gardenState()));
app.post('/api/garden/habits', async (c) => hqRoute(c, async () => { const h = garden.createHabit(await body(c)); garden.announceAuto(); xp.checkProgress(); return h; }));
app.put('/api/garden/habits/:id', async (c) => hqRoute(c, async () => garden.updateHabit(id(c.req.param('id')), await body(c))));
app.delete('/api/garden/habits/:id', (c) => hqRoute(c, () => garden.removeHabit(id(c.req.param('id')))));
app.post('/api/garden/habits/:id/move', async (c) => hqRoute(c, async () => garden.moveHabit(id(c.req.param('id')), (await body(c)).dir === -1 ? -1 : 1)));
app.post('/api/garden/habits/:id/tick', async (c) => hqRoute(c, async () => { const b = await body(c); const h = garden.tick(id(c.req.param('id')), b.date, b.delta); xp.checkProgress(); return h; }));
app.get('/api/body', (c) => hqRoute(c, () => body_.bodyState()));
app.put('/api/body/profile', async (c) => hqRoute(c, async () => body_.saveBodyProfile(await body(c))));
app.post('/api/body/weight', async (c) => hqRoute(c, async () => { const b = await body(c); body_.addWeight(String(b.date), b.kg); xp.checkProgress(); }));
app.delete('/api/body/weight/:date', (c) => hqRoute(c, () => body_.deleteWeight(c.req.param('date'))));
app.post('/api/body/phase', async (c) => hqRoute(c, async () => body_.startPhase(await body(c))));
app.post('/api/body/phase/end', (c) => hqRoute(c, () => body_.endPhase()));
app.get('/api/market', (c) => c.json(kitchen.marketState(wk(c))));
app.post('/api/market/check', async (c) => hqRoute(c, async () => { const b = await body(c); kitchen.checkItem(String(b.week ?? ''), String(b.key ?? ''), !!b.checked); }));
app.post('/api/market/extras', async (c) => hqRoute(c, async () => { const b = await body(c); kitchen.addExtra(String(b.week ?? ''), b); }));
app.delete('/api/market/extras/:id', (c) => hqRoute(c, () => kitchen.deleteExtra(id(c.req.param('id')))));
app.post('/api/market/pantry', async (c) => hqRoute(c, async () => kitchen.addPantry(await body(c))));
app.delete('/api/market/pantry', async (c) => hqRoute(c, async () => kitchen.removePantry(String((await body(c)).key ?? ''))));
app.post('/api/market/finish', async (c) => hqRoute(c, async () => kitchen.finishShop(String((await body(c)).week ?? ''))));

startCalendarSync();
hq.resumeSessions();
news.startNewsSchedule();
bedroom.startBedroomSchedule();
gym.startGarminSchedule();
kitchen.startKitchenSchedule();
garden.startGardenSchedule(() => xp.checkProgress());
// Each minute: routine reminders, new badges and level-ups.
const progressTick = () => {
  try { routines.routineReminders(); gym.gymReminders(); kitchen.kitchenReminders(); xp.checkProgress(); } catch (e) { console.warn('[progress]', e); }
};
setInterval(progressTick, 60_000);
setTimeout(progressTick, 4_000);

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port }, () => console.log(`MiniAnnapolis server on http://localhost:${port}`));
