import './env.ts';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { DayPlan, MANotification, NewCalendarEvent } from '@ma/shared';
import { db } from './db.ts';
import { createICloudEvent, deleteICloudEvent, icloudConfigured } from './calendar/icloud.ts';
import { getCalendar, startCalendarSync, syncCalendars } from './calendar/sync.ts';
import { getPlan, planStats, savePlan } from './plans.ts';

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

startCalendarSync();

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port }, () => console.log(`MiniAnnapolis server on http://localhost:${port}`));
