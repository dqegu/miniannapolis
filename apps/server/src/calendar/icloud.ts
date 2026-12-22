import { randomUUID } from 'node:crypto';
import { createDAVClient, type DAVCalendar } from 'tsdav';
import { env } from '../env.ts';
import { buildIcs, expandIcs, type Occurrence } from './ics.ts';

type Client = Awaited<ReturnType<typeof createDAVClient>>;
let client: Promise<Client> | null = null;

export const icloudConfigured = () => !!(env.icloudEmail && env.icloudPassword);

function getClient() {
  client ??= createDAVClient({
    serverUrl: 'https://caldav.icloud.com',
    credentials: { username: env.icloudEmail, password: env.icloudPassword },
    authMethod: 'Basic',
    defaultAccountType: 'caldav',
  }).catch((e) => {
    client = null; // retry next time
    throw e;
  });
  return client;
}

async function eventCalendars(): Promise<DAVCalendar[]> {
  const c = await getClient();
  const cals = await c.fetchCalendars();
  return cals.filter((cal) => (cal.components ?? []).includes('VEVENT'));
}

export interface ICloudOccurrence extends Occurrence {
  calendarName: string;
  /** Only set for the personal calendar: the only one MA may delete from. */
  href: string | null;
}

export async function fetchICloud(from: Date, to: Date): Promise<ICloudOccurrence[]> {
  const c = await getClient();
  const out: ICloudOccurrence[] = [];
  for (const cal of await eventCalendars()) {
    const objects = await c.fetchCalendarObjects({ calendar: cal, timeRange: { start: from.toISOString(), end: to.toISOString() } });
    const name = typeof cal.displayName === 'string' ? cal.displayName : 'iCloud';
    for (const o of objects) {
      if (!o.data) continue;
      try {
        for (const occ of expandIcs(o.data, from, to)) out.push({ ...occ, calendarName: name, href: name === PERSONAL_CALENDAR ? o.url : null });
      } catch {
        // Skip a single malformed event rather than failing the whole sync.
      }
    }
  }
  return out;
}

/** MA only ever writes to (and deletes from) this one personal iCloud calendar. */
export const PERSONAL_CALENDAR = 'Home';

export async function createICloudEvent(title: string, start: string, end: string, allDay: boolean) {
  const c = await getClient();
  const cals = await eventCalendars();
  const cal = cals.find((x) => x.displayName === PERSONAL_CALENDAR);
  if (!cal) throw new Error(`No iCloud calendar called "${PERSONAL_CALENDAR}" found`);
  const uid = `${randomUUID()}@miniannapolis`;
  const res = await c.createCalendarObject({ calendar: cal, filename: `${uid}.ics`, iCalString: buildIcs(uid, title, start, end, allDay) });
  if (!res.ok) throw new Error(`iCloud refused the event (HTTP ${res.status})`);
}

export async function deleteICloudEvent(href: string) {
  const c = await getClient();
  const home = (await c.fetchCalendars()).find((x) => x.displayName === PERSONAL_CALENDAR);
  if (!home || !href.startsWith(home.url)) throw new Error(`MiniAnnapolis only deletes events from your iCloud ${PERSONAL_CALENDAR} calendar`);
  const res = await c.deleteCalendarObject({ calendarObject: { url: href, etag: undefined } as never });
  if (!res.ok && res.status !== 404) throw new Error(`iCloud refused the delete (HTTP ${res.status})`);
}
