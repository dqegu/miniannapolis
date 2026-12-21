import type { MANotification } from '@ma/shared';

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
