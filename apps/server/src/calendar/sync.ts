import type { CalendarEvent, CalendarResponse, CalendarSourceId, CalendarSourceStatus } from '@ma/shared';
import { env } from '../env.ts';
import { expandIcs, type Occurrence } from './ics.ts';
import { fetchICloud, icloudConfigured } from './icloud.ts';

/** Sync window: a week back, ten weeks ahead. */
const BACK_DAYS = 7;
const AHEAD_DAYS = 70;
const EVERY_MS = 10 * 60 * 1000;

interface Tagged extends Occurrence {
  source: CalendarSourceId;
  calendarName: string;
  href: string | null;
}

let events: CalendarEvent[] = [];
let syncedAt: string | null = null;
let syncing: Promise<void> | null = null;
const status = new Map<CalendarSourceId, CalendarSourceStatus>();

const SOURCES: Array<{ id: CalendarSourceId; name: string; editable: boolean; configured: () => boolean; fetch: (from: Date, to: Date) => Promise<Tagged[]> }> = [
  {
    id: 'icloud', name: 'iCloud', editable: true, configured: icloudConfigured,
    fetch: async (from, to) => (await fetchICloud(from, to)).map((o) => ({ ...o, source: 'icloud' as const })),
  },
  { id: 'outlook-personal', name: 'Outlook', editable: false, configured: () => !!env.outlookPersonalIcs, fetch: icsSource('outlook-personal', env.outlookPersonalIcs, 'Outlook') },
  { id: 'outlook-uni', name: 'Uni Outlook', editable: false, configured: () => !!env.outlookUniIcs, fetch: icsSource('outlook-uni', env.outlookUniIcs, 'Uni') },
];

function icsSource(id: CalendarSourceId, url: string, calendarName: string) {
  return async (from: Date, to: Date): Promise<Tagged[]> => {
    const res = await fetch(url.replace(/^webcals?:/, 'https:'), { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw new Error(`Calendar link returned HTTP ${res.status}`);
    return expandIcs(await res.text(), from, to).map((o) => ({ ...o, source: id, calendarName, href: null }));
  };
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '');
const minuteKey = (iso: string, allDay: boolean) => (allDay ? iso : iso.slice(0, 16));

/** Merge the same event appearing in several calendars (same title and start). iCloud wins, since it's editable. */
export function dedupe(list: Tagged[]): CalendarEvent[] {
  const order: CalendarSourceId[] = ['icloud', 'outlook-personal', 'outlook-uni'];
  const sorted = [...list].sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source));
  const byKey = new Map<string, CalendarEvent>();
  for (const o of sorted) {
    const key = `${norm(o.title)}|${minuteKey(o.start, o.allDay)}`;
    const hit = byKey.get(key);
    if (hit) {
      if (!hit.sources.includes(o.source)) hit.sources.push(o.source);
      continue;
    }
    byKey.set(key, {
      id: `${o.source}:${o.uid}:${o.start}`,
      title: o.title, start: o.start, end: o.end, allDay: o.allDay, location: o.location,
      sources: [o.source], calendarName: o.calendarName, recurring: o.recurring, href: o.href,
    });
  }
  return [...byKey.values()].sort((a, b) => a.start.localeCompare(b.start));
}

export function syncCalendars(): Promise<void> {
  syncing ??= (async () => {
    const now = Date.now();
    const from = new Date(now - BACK_DAYS * 864e5), to = new Date(now + AHEAD_DAYS * 864e5);
    const all: Tagged[] = [];
    await Promise.all(
      SOURCES.filter((s) => s.configured()).map(async (s) => {
        try {
          const got = await s.fetch(from, to);
          all.push(...got);
          status.set(s.id, { id: s.id, name: s.name, ok: true, error: null, editable: s.editable, events: got.length });
        } catch (e) {
          // Keep the last good events for a source that is temporarily failing.
          const keep = events.filter((ev) => ev.sources[0] === s.id);
          status.set(s.id, { id: s.id, name: s.name, ok: false, error: friendly(e), editable: s.editable, events: keep.length });
          for (const k of keep) all.push({ uid: k.id, title: k.title, start: k.start, end: k.end, allDay: k.allDay, location: k.location, recurring: k.recurring, source: s.id, calendarName: k.calendarName, href: k.href });
        }
      }),
    );
    events = dedupe(all);
    syncedAt = new Date().toISOString();
  })().finally(() => (syncing = null));
  return syncing;
}

function friendly(e: unknown) {
  const m = e instanceof Error ? e.message : String(e);
  if (/401|unauthori[sz]ed|invalid credentials/i.test(m)) return 'Sign-in was refused. Check the app-specific password.';
  if (/timeout|ENOTFOUND|ECONN|fetch failed/i.test(m)) return 'Could not reach the calendar (offline?)';
  return m.slice(0, 160);
}

export async function getCalendar(from: Date, to: Date): Promise<CalendarResponse> {
  if (!syncedAt) await syncCalendars();
  const f = from.toISOString(), t = to.toISOString();
  const fd = f.slice(0, 10), td = t.slice(0, 10);
  return {
    events: events.filter((e) => (e.allDay ? e.end > fd && e.start < td : e.end > f && e.start < t)),
    sources: SOURCES.filter((s) => s.configured()).map((s) => status.get(s.id) ?? { id: s.id, name: s.name, ok: false, error: 'Not synced yet', editable: s.editable, events: 0 }),
    syncedAt,
  };
}

export function startCalendarSync() {
  syncCalendars().catch(() => undefined);
  setInterval(() => syncCalendars().catch(() => undefined), EVERY_MS).unref();
}
