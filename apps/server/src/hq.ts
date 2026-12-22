import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CaptureItem, FocusSession, HQSettings, HQState, Mission } from '@ma/shared';
import { db, DB_PATH } from './db.ts';
import { getPlan, localDate, savePlan } from './plans.ts';
import { createAction, currentSprint, getDoc, listActions, listGoals, setDoc, updateAction, weekOf } from './townhall.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS mission (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    date          TEXT NOT NULL,
    title         TEXT NOT NULL,
    goal_id       INTEGER,
    action_id     INTEGER,
    plan_index    INTEGER,
    done          INTEGER NOT NULL DEFAULT 0,
    dropped       INTEGER NOT NULL DEFAULT 0,
    position      REAL NOT NULL DEFAULT 0,
    focus_minutes INTEGER NOT NULL DEFAULT 0,
    created_at    TEXT NOT NULL DEFAULT (datetime('now')),
    done_at       TEXT
  );
  CREATE INDEX IF NOT EXISTS mission_date ON mission (date);
  CREATE TABLE IF NOT EXISTS focus_session (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    mission_id INTEGER,
    title      TEXT NOT NULL,
    minutes    INTEGER NOT NULL,
    started_at TEXT NOT NULL,
    ends_at    TEXT NOT NULL,
    ended_at   TEXT,
    completed  INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS capture (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    text       TEXT NOT NULL DEFAULT '',
    audio      TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
`);

const str = (v: unknown, max: number) => String(v ?? '').slice(0, max);
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return localDate(d);
};

// ---------------------------------------------------------------- missions

interface MissionRow { id: number; date: string; title: string; goal_id: number | null; action_id: number | null; plan_index: number | null; done: number; dropped: number; position: number; focus_minutes: number; created_at: string; done_at: string | null }
const toMission = (r: MissionRow): Mission => ({
  id: r.id, date: r.date, title: r.title, goalId: r.goal_id, actionId: r.action_id, planIndex: r.plan_index,
  done: !!r.done, position: r.position, focusMinutes: r.focus_minutes, createdAt: r.created_at, doneAt: r.done_at,
});
const getRow = (id: number) => db.prepare('SELECT * FROM mission WHERE id = ?').get(id) as MissionRow | undefined;
const rowsFor = (date: string) => db.prepare('SELECT * FROM mission WHERE date = ? AND dropped = 0 ORDER BY position, id').all(date) as unknown as MissionRow[];
const nextPosition = (date: string) => ((db.prepare('SELECT MAX(position) AS p FROM mission WHERE date = ?').get(date) as { p: number | null }).p ?? -1) + 1;

/** Bring the Clock Tower plan's priorities in as missions (the plan stays the source of truth for those). */
function syncPlan(date: string) {
  const plan = getPlan(date);
  const linked = new Map((db.prepare('SELECT * FROM mission WHERE date = ? AND plan_index IS NOT NULL').all(date) as unknown as MissionRow[]).map((r) => [r.plan_index!, r]));
  plan.priorities.forEach((p, i) => {
    const m = linked.get(i);
    if (!m) {
      // Plan priorities go to the top, in plan order.
      db.prepare('INSERT INTO mission (date, title, plan_index, done, position, done_at) VALUES (?, ?, ?, ?, ?, ?)').run(
        date, p.text || 'Priority', i, p.done ? 1 : 0, -100 + i, p.done ? new Date().toISOString() : null,
      );
    } else if (!m.dropped && (m.title !== p.text || !!m.done !== p.done)) {
      db.prepare('UPDATE mission SET title = ?, done = ?, done_at = ? WHERE id = ?').run(p.text || m.title, p.done ? 1 : 0, p.done ? m.done_at ?? new Date().toISOString() : null, m.id);
    }
  });
  // A priority removed from the plan leaves HQ too.
  for (const [i, m] of linked) if (i >= plan.priorities.length) db.prepare('DELETE FROM mission WHERE id = ?').run(m.id);
}

export function createMission(p: Partial<Mission>): Mission {
  const title = str(p.title, 200).trim();
  if (!title) throw new Error('A mission needs a name');
  const date = typeof p.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(p.date) ? p.date : localDate();
  let goalId = p.goalId ?? null;
  const actionId = p.actionId ?? null;
  if (actionId) {
    const existing = db.prepare('SELECT id FROM mission WHERE date = ? AND action_id = ? AND dropped = 0').get(date, actionId) as { id: number } | undefined;
    if (existing) return toMission(getRow(existing.id)!);
    const a = db.prepare('SELECT goal_id FROM weekly_action WHERE id = ?').get(actionId) as { goal_id: number | null } | undefined;
    goalId ??= a?.goal_id ?? null;
  }
  const { lastInsertRowid } = db.prepare('INSERT INTO mission (date, title, goal_id, action_id, position) VALUES (?, ?, ?, ?, ?)').run(date, title, goalId, actionId, nextPosition(date));
  return toMission(getRow(Number(lastInsertRowid))!);
}

export function updateMission(id: number, p: Partial<Mission>): Mission | null {
  const r = getRow(id);
  if (!r) return null;
  const done = p.done === undefined ? !!r.done : !!p.done;
  const title = str(p.title ?? r.title, 200).trim() || r.title;
  db.prepare('UPDATE mission SET title = ?, done = ?, done_at = ?, goal_id = ? WHERE id = ?').run(
    title, done ? 1 : 0, done ? r.done_at ?? new Date().toISOString() : null, p.goalId === undefined ? r.goal_id : p.goalId, id,
  );
  // Ticking off writes back to where the mission came from.
  if (r.plan_index !== null) {
    const plan = getPlan(r.date);
    if (plan.priorities[r.plan_index]) {
      plan.priorities[r.plan_index] = { ...plan.priorities[r.plan_index], done, text: title };
      savePlan(r.date, { priorities: plan.priorities }, false);
    }
  }
  if (r.action_id !== null && p.done !== undefined) updateAction(r.action_id, { done });
  return toMission(getRow(id)!);
}

/** Missions that came from the Clock Tower plan are hidden rather than deleted, so they don't come back on the next sync. */
export function deleteMission(id: number) {
  const r = getRow(id);
  if (!r) return;
  if (r.plan_index !== null) db.prepare('UPDATE mission SET dropped = 1 WHERE id = ?').run(id);
  else db.prepare('DELETE FROM mission WHERE id = ?').run(id);
}

export function reorderMissions(ids: number[]) {
  const set = db.prepare('UPDATE mission SET position = ? WHERE id = ?');
  ids.slice(0, 200).forEach((id, i) => set.run(i, Number(id)));
}

/** What to do with an unfinished mission from an earlier day. */
export function rollover(id: number, to: 'today' | 'sprint' | 'drop') {
  const r = getRow(id);
  if (!r) return;
  const today = localDate();
  if (to === 'today') {
    db.prepare('UPDATE mission SET date = ?, plan_index = NULL, position = ? WHERE id = ?').run(today, nextPosition(today), id);
    return;
  }
  if (to === 'sprint' && r.action_id === null) {
    // Not from the sprint yet: add it to this week's actions.
    const s = currentSprint();
    const week = s ? weekOf(s) : 0;
    if (!s || week < 1) throw new Error('No sprint is running yet, so there is nowhere to send it back to');
    createAction({ sprintId: s.id, week, goalId: r.goal_id, title: r.title });
  }
  db.prepare('UPDATE mission SET dropped = 1 WHERE id = ?').run(id);
}

// ---------------------------------------------------------------- settings & macOS Focus via Shortcuts

const DEFAULT_SETTINGS: HQSettings = { macFocus: false, onShortcut: 'MA Mission On', offShortcut: 'MA Mission Off' };
export const getSettings = () => ({ ...DEFAULT_SETTINGS, ...getDoc<Partial<HQSettings>>('hq_settings', {}) });
const cleanName = (v: unknown, fallback: string) => str(v, 80).replace(/[\u0000-\u001f]/g, '').trim() || fallback;
export function saveSettings(p: Partial<HQSettings>): HQSettings {
  const cur = getSettings();
  const next: HQSettings = {
    macFocus: p.macFocus === undefined ? cur.macFocus : !!p.macFocus,
    onShortcut: cleanName(p.onShortcut ?? cur.onShortcut, DEFAULT_SETTINGS.onShortcut),
    offShortcut: cleanName(p.offShortcut ?? cur.offShortcut, DEFAULT_SETTINGS.offShortcut),
  };
  setDoc('hq_settings', next);
  return next;
}

const SHORTCUTS = '/usr/bin/shortcuts';
export const canRunShortcuts = () => process.platform === 'darwin' && existsSync(SHORTCUTS);

/** Run a named Shortcut (no shell involved: the name is passed as a single argument). */
export function runShortcut(name: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (!canRunShortcuts()) return reject(new Error('Shortcuts only run when the MiniAnnapolis server is on your Mac'));
    execFile(SHORTCUTS, ['run', name], { timeout: 30_000 }, (err, out, stderr) => {
      if (!err) return resolve();
      const msg = `${stderr}\n${out}`.trim();
      // Shortcuts often says nothing when it isn't attached to a terminal; a missing shortcut is by far the usual cause.
      reject(new Error(!msg || /couldn.t find|not found|no shortcut/i.test(msg)
        ? `Couldn't run "${name}". Check there's a shortcut with exactly that name in the Shortcuts app on this Mac`
        : `Shortcuts said: ${msg.slice(0, 200)}`));
    });
  });
}

function focus(on: boolean) {
  const s = getSettings();
  if (!s.macFocus || !canRunShortcuts()) return;
  runShortcut(on ? s.onShortcut : s.offShortcut).catch((e) => console.warn('[hq] Focus shortcut failed:', e.message));
}

// ---------------------------------------------------------------- focus sessions ("going undercover")

interface SessionRow { id: number; mission_id: number | null; title: string; minutes: number; started_at: string; ends_at: string; ended_at: string | null; completed: number }
const toSession = (r: SessionRow): FocusSession => ({
  id: r.id, missionId: r.mission_id, title: r.title, minutes: r.minutes, startedAt: r.started_at, endsAt: r.ends_at, endedAt: r.ended_at, completed: !!r.completed,
});
const activeRow = () => db.prepare('SELECT * FROM focus_session WHERE ended_at IS NULL ORDER BY id DESC LIMIT 1').get() as SessionRow | undefined;
let timer: ReturnType<typeof setTimeout> | null = null;

function finish(id: number, completed: boolean) {
  const r = db.prepare('SELECT * FROM focus_session WHERE id = ?').get(id) as SessionRow | undefined;
  if (!r || r.ended_at) return;
  const now = new Date();
  const end = completed ? new Date(r.ends_at) : now;
  const spent = Math.max(0, Math.round((end.getTime() - new Date(r.started_at).getTime()) / 60000));
  db.prepare('UPDATE focus_session SET ended_at = ?, completed = ? WHERE id = ?').run(end.toISOString(), completed ? 1 : 0, id);
  if (r.mission_id) db.prepare('UPDATE mission SET focus_minutes = focus_minutes + ? WHERE id = ?').run(spent, r.mission_id);
  if (completed) db.prepare("INSERT INTO notification (kind, building_id, text) VALUES ('plane', 'hq', ?)").run(`Mission complete: ${spent} min undercover on “${r.title}” 🕶️`);
  if (timer) clearTimeout(timer);
  timer = null;
  focus(false);
}

function schedule(r: SessionRow) {
  if (timer) clearTimeout(timer);
  const ms = new Date(r.ends_at).getTime() - Date.now();
  timer = setTimeout(() => finish(r.id, true), Math.max(0, Math.min(ms, 2 ** 31 - 1)));
}

export function startSession(p: { missionId?: number | null; minutes?: number; title?: string }): FocusSession {
  const minutes = Math.round(Number(p.minutes));
  if (!(minutes >= 1 && minutes <= 480)) throw new Error('Pick between 1 minute and 8 hours');
  const mission = p.missionId ? getRow(Number(p.missionId)) : undefined;
  const title = mission?.title ?? (str(p.title, 200).trim() || 'Secret mission');
  const prev = activeRow();
  if (prev) finish(prev.id, false);
  const start = new Date();
  const ends = new Date(start.getTime() + minutes * 60000);
  const { lastInsertRowid } = db.prepare('INSERT INTO focus_session (mission_id, title, minutes, started_at, ends_at) VALUES (?, ?, ?, ?, ?)').run(
    mission?.id ?? null, title, minutes, start.toISOString(), ends.toISOString(),
  );
  const r = db.prepare('SELECT * FROM focus_session WHERE id = ?').get(Number(lastInsertRowid)) as unknown as SessionRow;
  schedule(r);
  focus(true);
  return toSession(r);
}

export function stopSession(): FocusSession | null {
  const r = activeRow();
  if (!r) return null;
  finish(r.id, false);
  return toSession(db.prepare('SELECT * FROM focus_session WHERE id = ?').get(r.id) as unknown as SessionRow);
}

export function sessionState() {
  const a = activeRow();
  if (a && new Date(a.ends_at).getTime() <= Date.now()) finish(a.id, true);
  const active = activeRow();
  const last = db.prepare('SELECT * FROM focus_session WHERE ended_at IS NOT NULL ORDER BY id DESC LIMIT 1').get() as SessionRow | undefined;
  return { session: active ? toSession(active) : null, lastSession: last ? toSession(last) : null };
}

/** After a server restart, pick the running session back up (or close it if it ended while we were away). */
export function resumeSessions() {
  const r = activeRow();
  if (r) schedule(r);
}

// ---------------------------------------------------------------- quick capture

const VOICE_DIR = join(dirname(DB_PATH), 'voice');
const VOICE_FILE = /^[a-f0-9-]{36}\.(webm|m4a|mp4|ogg|wav)$/;
interface CaptureRow { id: number; text: string; audio: string | null; created_at: string }
const toCapture = (r: CaptureRow): CaptureItem => ({ id: r.id, text: r.text, audio: r.audio ? `/api/hq/voice/${r.audio}` : null, createdAt: r.created_at });

export const listInbox = () => (db.prepare('SELECT * FROM capture ORDER BY id DESC').all() as unknown as CaptureRow[]).map(toCapture);

export function captureText(text: unknown): CaptureItem {
  const t = str(text, 2000).trim();
  if (!t) throw new Error('Type something to capture');
  const { lastInsertRowid } = db.prepare('INSERT INTO capture (text) VALUES (?)').run(t);
  return toCapture(db.prepare('SELECT * FROM capture WHERE id = ?').get(Number(lastInsertRowid)) as unknown as CaptureRow);
}

export function captureVoice(audio: Uint8Array, type: string, transcript: string): CaptureItem {
  if (audio.byteLength < 200) throw new Error('That recording was empty');
  if (audio.byteLength > 15 * 1024 * 1024) throw new Error('Voice notes can be up to about 15 minutes');
  const ext = /mp4|m4a|aac/.test(type) ? 'm4a' : /ogg/.test(type) ? 'ogg' : /wav/.test(type) ? 'wav' : 'webm';
  mkdirSync(VOICE_DIR, { recursive: true });
  const file = `${crypto.randomUUID()}.${ext}`;
  writeFileSync(join(VOICE_DIR, file), audio);
  const { lastInsertRowid } = db.prepare('INSERT INTO capture (text, audio) VALUES (?, ?)').run(str(transcript, 2000).trim(), file);
  return toCapture(db.prepare('SELECT * FROM capture WHERE id = ?').get(Number(lastInsertRowid)) as unknown as CaptureRow);
}

export function voicePath(file: string): string | null {
  if (!VOICE_FILE.test(file)) return null;
  const p = join(VOICE_DIR, file);
  return existsSync(p) ? p : null;
}

export function updateCapture(id: number, text: unknown) {
  db.prepare('UPDATE capture SET text = ? WHERE id = ?').run(str(text, 2000), id);
}

export function deleteCapture(id: number) {
  const r = db.prepare('SELECT * FROM capture WHERE id = ?').get(id) as CaptureRow | undefined;
  if (!r) return;
  if (r.audio && VOICE_FILE.test(r.audio)) {
    try { unlinkSync(join(VOICE_DIR, r.audio)); } catch { /* already gone */ }
  }
  db.prepare('DELETE FROM capture WHERE id = ?').run(id);
}

/** Turn an inbox item into one of today's missions. */
export function captureToMission(id: number): Mission {
  const r = db.prepare('SELECT * FROM capture WHERE id = ?').get(id) as CaptureRow | undefined;
  if (!r) throw new Error('That note is gone');
  const title = r.text.trim().split('\n')[0].slice(0, 200) || 'Voice note mission';
  const m = createMission({ title });
  deleteCapture(id);
  return m;
}

// ---------------------------------------------------------------- everything at once

export function hqState(date = localDate()): HQState {
  syncPlan(date);
  const missions = rowsFor(date).map(toMission);
  const leftover = date === localDate()
    ? (db.prepare('SELECT * FROM mission WHERE date < ? AND date >= ? AND done = 0 AND dropped = 0 ORDER BY date DESC, position').all(date, addDays(date, -7)) as unknown as MissionRow[]).map(toMission)
    : [];
  const sprint = currentSprint(date);
  const week = sprint ? weekOf(sprint, date) : 0;
  const taken = new Set(missions.map((m) => m.actionId).filter(Boolean));
  const sprintActions = sprint && week > 0 ? listActions(sprint.id).filter((a) => a.week === week && !a.done && !taken.has(a.id)) : [];
  const { session, lastSession } = sessionState();
  const { m } = db.prepare("SELECT COALESCE(SUM(ROUND((julianday(COALESCE(ended_at, ?)) - julianday(started_at)) * 1440)), 0) AS m FROM focus_session WHERE started_at >= ?").get(
    new Date().toISOString(), new Date(`${date}T00:00:00`).toISOString(),
  ) as { m: number };
  return {
    date,
    missions,
    leftover,
    sprintActions,
    goals: listGoals().filter((g) => g.status === 'active').map((g) => ({ id: g.id, title: g.title, area: g.area })),
    session,
    lastSession,
    inbox: listInbox(),
    settings: getSettings(),
    canRunShortcuts: canRunShortcuts(),
    todayFocusMinutes: m,
  };
}
