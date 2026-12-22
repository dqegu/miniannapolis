import type { Friend, NewFriend, RadioSettings, CalendarResponse, DayPlan, DreamProfile, Goal, MANotification, NewCalendarEvent, NewGoal, PlanStats, ProfileDraft, QuestAnswers, Sprint, TownHallState, WeekReview, WeeklyAction } from '@ma/shared';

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

// ---------------------------------------------------------------- Town Hall

const put = (body: unknown): RequestInit => ({ method: 'PUT', body: JSON.stringify(body) });
const post = (body: unknown): RequestInit => ({ method: 'POST', body: JSON.stringify(body) });

export const getTownHall = () => json<TownHallState>('/townhall');
export const saveProfile = (p: Partial<DreamProfile>) => json<DreamProfile>('/townhall/profile', put(p));
export const saveQuestStep = (step: string, answers: Record<string, string>) => json<QuestAnswers>(`/townhall/quest/${step}`, put(answers));
export const draftProfile = () => json<ProfileDraft>('/townhall/quest/draft', { method: 'POST' });
export const createGoal = (g: NewGoal) => json<Goal>('/goals', post(g));
export const updateGoal = (id: number, g: Partial<Goal>) => json<Goal>(`/goals/${id}`, put(g));
export const deleteGoal = (id: number) => json<{ ok: true }>(`/goals/${id}`, { method: 'DELETE' });
export const createSprint = (start: string, goalIds: number[]) => json<Sprint>('/sprints', post({ start, goalIds }));
export const updateSprint = (id: number, p: { goalIds?: number[]; end?: string; start?: string }) => json<Sprint>(`/sprints/${id}`, put(p));
export const createAction = (a: Partial<WeeklyAction>) => json<WeeklyAction>('/actions', post(a));
export const updateAction = (id: number, a: Partial<WeeklyAction>) => json<WeeklyAction>(`/actions/${id}`, put(a));
export const deleteAction = (id: number) => json<{ ok: true }>(`/actions/${id}`, { method: 'DELETE' });
export const saveReview = (sprintId: number, week: number, r: Partial<WeekReview>) => json<WeekReview>(`/reviews/${sprintId}/${week}`, put(r));

// ---------------------------------------------------------------- Radio Station

export const getRadio = () => json<RadioSettings>('/radio');
export const setRadioPlaylist = (link: string) =>
  json<RadioSettings>('/radio/playlist', { method: 'PUT', body: JSON.stringify({ link }) });

// ---------------------------------------------------------------- Friends

export const getFriends = () => json<Friend[]>('/friends');
export const createFriend = (f: NewFriend) => json<Friend>('/friends', { method: 'POST', body: JSON.stringify(f) });
export const updateFriend = (id: string, f: Partial<NewFriend>) =>
  json<Friend>(`/friends/${id}`, { method: 'PUT', body: JSON.stringify(f) });
export const deleteFriend = (id: string) => json<{ ok: true }>(`/friends/${id}`, { method: 'DELETE' });
