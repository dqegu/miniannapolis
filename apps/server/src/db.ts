import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

export const DB_PATH = resolve(process.env.MA_DB_PATH ?? new URL('../data/ma.db', import.meta.url).pathname);
mkdirSync(dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS notification (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    kind        TEXT NOT NULL CHECK (kind IN ('plane','bubble','push')),
    building_id TEXT,
    text        TEXT NOT NULL,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    seen        INTEGER NOT NULL DEFAULT 0
  );
`);

// Seed a welcome message on first run so the city has something to fly.
const { n } = db.prepare('SELECT COUNT(*) AS n FROM notification').get() as { n: number };
if (n === 0) {
  const insert = db.prepare('INSERT INTO notification (kind, building_id, text) VALUES (?, ?, ?)');
  insert.run('plane', null, 'Welcome to MiniAnnapolis ✨');
  insert.run('bubble', 'town-hall', 'Ready to start your Discovery Quest?');
  insert.run('bubble', 'clock-tower', 'Let’s plan tomorrow together');
}
