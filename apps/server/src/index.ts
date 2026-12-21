import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { MANotification } from '@ma/shared';
import { db } from './db.ts';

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

const port = Number(process.env.PORT ?? 8787);
serve({ fetch: app.fetch, port }, () => console.log(`MiniAnnapolis server on http://localhost:${port}`));
