import type { CalendarResponse, DayPlan, MANotification, NewCalendarEvent, PlanStats } from '@ma/shared';

const BASE = import.meta.env.VITE_API_URL ?? '/api';

export async function fetchNotifications(): Promise<MANotification[]> {
  try {
    const r = await fetch(`${BASE}/notifications`);
    if (!r.ok) return [];
    return (await r.json()) as MANotification[];
  } catch {
    return []; // Server not running: the city still works offline.
  }
}

export async function markSeen(id: number): Promise<void> {
  try {
    await fetch(`${BASE}/notifications/${id}/seen`, { method: 'POST' });
  } catch {
    /* offline */
  }
}

// ---------------------------------------------------------------- Clock Tower

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`${BASE}${path}`, { ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? `Request failed (${r.status})`);
  return body as T;
}

export const getCalendar = (from: Date, to: Date) =>
  json<CalendarResponse>(`/calendar?from=${encodeURIComponent(from.toISOString())}&to=${encodeURIComponent(to.toISOString())}`);
export const syncCalendar = () => json<{ ok: true }>('/calendar/sync', { method: 'POST' });
export const addEvent = (e: NewCalendarEvent) => json<{ ok: true }>('/calendar/events', { method: 'POST', body: JSON.stringify(e) });
export const deleteEvent = (href: string) => json<{ ok: true }>(`/calendar/events?href=${encodeURIComponent(href)}`, { method: 'DELETE' });

export const getPlan = (date: string) => json<DayPlan>(`/plans/${date}`);
export const savePlan = (date: string, plan: Partial<DayPlan> & { ritual?: boolean }) =>
  json<DayPlan>(`/plans/${date}`, { method: 'PUT', body: JSON.stringify(plan) });
export const getPlanStats = () => json<PlanStats>('/plans/stats');
