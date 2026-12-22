import './env.ts';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { DayPlan, MANotification, NewCalendarEvent, NewFriend } from '@ma/shared';
import { db } from './db.ts';
import { createICloudEvent, deleteICloudEvent, icloudConfigured } from './calendar/icloud.ts';
import { getCalendar, startCalendarSync, syncCalendars } from './calendar/sync.ts';
import { getPlan, planStats, savePlan } from './plans.ts';
import * as th from './townhall.ts';
import { draftProfile, questIsEmpty } from './quest.ts';
import { aiErrorMessage } from './ai.ts';
import { getRadio, setRadioPlaylist } from './radio.ts';
import { createFriend, deleteFriend, listFriends, updateFriend } from './friends.ts';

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

startCalendarSync();

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port }, () => console.log(`MiniAnnapolis server on http://localhost:${port}`));
