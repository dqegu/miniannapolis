import ICAL from 'ical.js';

export interface Occurrence {
  uid: string;
  title: string;
  start: string; // ISO, or YYYY-MM-DD when allDay
  end: string;
  allDay: boolean;
  location: string | null;
  recurring: boolean;
}

const pad = (n: number) => String(n).padStart(2, '0');
const dateOnly = (t: ICAL.Time) => `${t.year}-${pad(t.month)}-${pad(t.day)}`;

function registerTimezones(root: ICAL.Component) {
  for (const vtz of root.getAllSubcomponents('vtimezone')) {
    const tzid = String(vtz.getFirstPropertyValue('tzid') ?? '');
    if (tzid && !ICAL.TimezoneService.has(tzid)) ICAL.TimezoneService.register(new ICAL.Timezone(vtz));
  }
}

/**
 * Parse an iCalendar document and expand every event (including repeating ones,
 * their exceptions and EXDATEs) into the occurrences that overlap [from, to).
 */
export function expandIcs(text: string, from: Date, to: Date): Occurrence[] {
  const root = new ICAL.Component(ICAL.parse(text));
  registerTimezones(root);
  const vevents = root.getAllSubcomponents('vevent');

  // Group masters and their RECURRENCE-ID exceptions by UID.
  const byUid = new Map<string, { master: ICAL.Component | null; exceptions: ICAL.Component[] }>();
  for (const v of vevents) {
    const uid = String(v.getFirstPropertyValue('uid') ?? Math.random());
    let g = byUid.get(uid);
    if (!g) byUid.set(uid, (g = { master: null, exceptions: [] }));
    if (v.hasProperty('recurrence-id')) g.exceptions.push(v);
    else g.master = v;
  }

  const out: Occurrence[] = [];
  const fromMs = from.getTime(), toMs = to.getTime();
  const push = (uid: string, ev: ICAL.Event, start: ICAL.Time, end: ICAL.Time, recurring: boolean) => {
    if (String(ev.component.getFirstPropertyValue('status') ?? '').toUpperCase() === 'CANCELLED') return;
    const allDay = start.isDate;
    const s = start.toJSDate().getTime(), e = end.toJSDate().getTime();
    if (e <= fromMs || s >= toMs) return;
    out.push({
      uid,
      title: ev.summary || '(no title)',
      start: allDay ? dateOnly(start) : new Date(s).toISOString(),
      end: allDay ? dateOnly(end) : new Date(e).toISOString(),
      allDay,
      location: ev.location || null,
      recurring,
    });
  };

  for (const [uid, g] of byUid) {
    const master = g.master ?? g.exceptions[0];
    if (!master) continue;
    const ev = new ICAL.Event(master);
    if (g.master) for (const x of g.exceptions) ev.relateException(x);
    if (!ev.isRecurring()) {
      push(uid, ev, ev.startDate, ev.endDate ?? ev.startDate, false);
      continue;
    }
    const it = ev.iterator();
    for (let i = 0, next = it.next(); next && i < 3000; i++, next = it.next()) {
      if (next.toJSDate().getTime() >= toMs) break;
      const d = ev.getOccurrenceDetails(next);
      push(uid, d.item, d.startDate, d.endDate, true);
    }
  }
  return out;
}

const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
const utc = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** A minimal VEVENT document for creating an event over CalDAV. */
export function buildIcs(uid: string, title: string, start: string, end: string, allDay: boolean) {
  const dt = allDay
    ? [`DTSTART;VALUE=DATE:${start.replace(/-/g, '')}`, `DTEND;VALUE=DATE:${end.replace(/-/g, '')}`]
    : [`DTSTART:${utc(start)}`, `DTEND:${utc(end)}`];
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MiniAnnapolis//Clock Tower//EN', 'CALSCALE:GREGORIAN',
    'BEGIN:VEVENT', `UID:${uid}`, `DTSTAMP:${utc(new Date().toISOString())}`, ...dt, `SUMMARY:${esc(title)}`,
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}
