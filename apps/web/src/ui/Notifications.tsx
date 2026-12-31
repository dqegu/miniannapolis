import { useCallback, useEffect, useState } from 'react';
import { BUILDINGS, ROUTINE_AUTO_LABELS, type BuildingId, type MANotification, type NotificationsState, type Routine, type RoutineAuto } from '@ma/shared';
import * as api from './api';

/** Where to go to do an auto-ticked item. */
const AUTO_BUILDING: Record<RoutineAuto, BuildingId> = {
  broadcast: 'news-studio', 'plan-today': 'clock-tower', review: 'bedroom', journal: 'bedroom', 'plan-tomorrow': 'clock-tower',
  visualisation: 'bedroom', 'in-bed': 'bedroom', 'week-review': 'town-hall', 'plan-week': 'town-hall', 'inbox-zero': 'hq', workout: 'gym', 'meal-plan': 'restaurant',
};

/** Keeps the 🔔 state fresh: on open, every minute, and whenever something in the app changes progress. */
export function useNotifications() {
  const [state, setState] = useState<NotificationsState | null>(null);
  const load = useCallback(() => api.getRoutines().then(setState).catch(() => undefined), []);
  useEffect(() => {
    load();
    const t = setInterval(load, 60_000);
    window.addEventListener('ma-progress', load);
    window.addEventListener('ma-bedroom', load);
    return () => { clearInterval(t); window.removeEventListener('ma-progress', load); window.removeEventListener('ma-bedroom', load); };
  }, [load]);
  return { state, reload: load };
}

/** The 🔔 count: unseen notifications plus what's left of the routine that's on right now. */
export function bellCount(s: NotificationsState | null) {
  if (!s) return 0;
  const cur = s.routines.find((r) => r.current);
  return s.unseen + (cur ? cur.items.filter((i) => !i.done).length : 0);
}

export function BellButton({ state, onClick }: { state: NotificationsState | null; onClick: () => void }) {
  const n = bellCount(state);
  return (
    <button className="hud-btn hud-bell" onClick={onClick} aria-label={`Notifications and routines${n ? `, ${n} to see` : ''}`}>
      🔔{n > 0 && <span className="hud-bell-count">{n > 99 ? '99+' : n}</span>}
    </button>
  );
}

const ago = (iso: string) => {
  const t = new Date(iso.includes('T') ? iso : `${iso.replace(' ', 'T')}Z`).getTime();
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 1440) return `${Math.round(m / 60)}h ago`;
  return new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};

export function NotificationsPanel({ state, reload, onClose, onOpen }: { state: NotificationsState | null; reload: () => Promise<unknown>; onClose: () => void; onOpen: (id: BuildingId) => void }) {
  const [tab, setTab] = useState<'routines' | 'inbox'>('routines');
  // Opening the inbox counts as seeing everything in it.
  useEffect(() => {
    if (tab === 'inbox' && state?.unseen) api.markAllSeen().then(reload).catch(() => undefined);
  }, [tab, state?.unseen, reload]);

  return (
    <div className="panel-backdrop" onClick={onClose}>
      <aside className="panel panel-wide district-manifestation notif-panel" onClick={(e) => e.stopPropagation()}>
        <button className="panel-close" onClick={onClose} aria-label="Close">✕</button>
        <div className="panel-title">
          <div className="panel-emoji">🔔</div>
          <h2>Notifications</h2>
        </div>
        <div className="panel-body">
          <div className="news-seg-btns notif-tabs">
            <button className={`ct-chipbtn ${tab === 'routines' ? 'is-on' : ''}`} onClick={() => setTab('routines')}>✅ Routines</button>
            <button className={`ct-chipbtn ${tab === 'inbox' ? 'is-on' : ''}`} onClick={() => setTab('inbox')}>
              💌 Updates {state?.unseen ? <span className="notif-dot">{state.unseen}</span> : null}
            </button>
          </div>
          {!state ? (
            <p className="ct-muted">Loading…</p>
          ) : tab === 'routines' ? (
            <div className="ct">
              {state.routines.map((r) => <RoutineCard key={r.id} r={r} reload={reload} onOpen={(id) => { onClose(); onOpen(id); }} />)}
              <p className="ct-muted"><small>Items marked <b>auto</b> tick themselves when you do them in MA. Every tick earns XP.</small></p>
            </div>
          ) : (
            <Inbox list={state.notifications} onOpen={(id) => { onClose(); onOpen(id); }} />
          )}
        </div>
      </aside>
    </div>
  );
}

function RoutineCard({ r, reload, onOpen }: { r: Routine; reload: () => Promise<unknown>; onOpen: (id: BuildingId) => void }) {
  const [open, setOpen] = useState(r.current);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const done = r.items.filter((i) => i.done).length;
  const act = async (fn: () => Promise<unknown>) => {
    try { setErr(null); await fn(); await reload(); api.progressChanged(); } catch (e) { setErr(e instanceof Error ? e.message : 'Something went wrong'); }
  };
  const all = r.items.length > 0 && done === r.items.length;

  return (
    <div className={`ct-card routine ${r.current ? 'is-current' : ''} ${all ? 'is-complete' : ''}`}>
      <button className="hq-setup-head" onClick={() => setOpen(!open)}>
        <span className="ct-card-title">{r.emoji} {r.title} {r.current && <span className="routine-now">now</span>}</span>
        <span className="routine-count">{all ? '✨ Done' : `${done}/${r.items.length}`}</span>
      </button>
      <div className="routine-bar"><span style={{ width: `${r.items.length ? (done / r.items.length) * 100 : 0}%` }} /></div>
      {open && (
        <>
          <ul className="routine-items">
            {r.items.map((i, k) => (
              <li key={i.id} className={i.done ? 'is-done' : ''}>
                {editing ? (
                  <>
                    <input className="ct-input" defaultValue={i.title} onBlur={(e) => e.target.value.trim() && e.target.value !== i.title && act(() => api.renameRoutineItem(i.id, e.target.value))} />
                    <button className="routine-mini" disabled={k === 0} onClick={() => act(() => api.moveRoutineItem(i.id, -1))} aria-label="Move up">↑</button>
                    <button className="routine-mini" disabled={k === r.items.length - 1} onClick={() => act(() => api.moveRoutineItem(i.id, 1))} aria-label="Move down">↓</button>
                    <button className="routine-mini" onClick={() => act(() => api.deleteRoutineItem(i.id))} aria-label="Remove">✕</button>
                  </>
                ) : (
                  <>
                    <label className="routine-check">
                      <input type="checkbox" checked={i.done} disabled={i.doneBy === 'auto'} onChange={(e) => act(() => api.checkRoutine(i.id, e.target.checked))} />
                      <span>{i.title}</span>
                    </label>
                    {i.auto && (
                      <button className="routine-auto" title={`Ticks itself ${ROUTINE_AUTO_LABELS[i.auto]}`} onClick={() => onOpen(AUTO_BUILDING[i.auto!])}>
                        auto · {BUILDINGS[AUTO_BUILDING[i.auto]].emoji}
                      </button>
                    )}
                  </>
                )}
              </li>
            ))}
          </ul>
          {editing && (
            <form className="routine-add" onSubmit={(e) => { e.preventDefault(); if (adding.trim()) { act(() => api.addRoutineItem(r.id, adding)); setAdding(''); } }}>
              <input className="ct-input" placeholder="Add a step…" value={adding} onChange={(e) => setAdding(e.target.value)} />
              <button className="ct-chipbtn" type="submit">Add</button>
            </form>
          )}
          <div className="routine-foot">
            <small className="ct-muted">{r.when}</small>
            <button className="ct-link" onClick={() => setEditing(!editing)}>{editing ? 'Done editing' : '✎ Edit steps'}</button>
          </div>
          {err && <p className="ct-error">⚠ {err}</p>}
        </>
      )}
    </div>
  );
}

function Inbox({ list, onOpen }: { list: MANotification[]; onOpen: (id: BuildingId) => void }) {
  if (!list.length) return <p className="ct-muted">Nothing yet. Planes and bubbles from around the city will collect here.</p>;
  return (
    <ul className="notif-list">
      {list.map((n) => (
        <li key={n.id} className={n.seen ? '' : 'is-new'}>
          <span className="notif-icon">{n.buildingId ? BUILDINGS[n.buildingId].emoji : n.kind === 'plane' ? '✈️' : '💬'}</span>
          <div className="notif-body">
            <div>{n.text}</div>
            <small>{ago(n.createdAt)}{n.buildingId ? ` · ${BUILDINGS[n.buildingId].name}` : ''}</small>
          </div>
          {n.buildingId && <button className="ct-chipbtn" onClick={() => onOpen(n.buildingId!)}>Open</button>}
        </li>
      ))}
    </ul>
  );
}
