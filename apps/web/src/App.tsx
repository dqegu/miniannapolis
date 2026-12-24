import { useCallback, useEffect, useMemo, useState } from 'react';
import { BUILDINGS, type BuildingId } from '@ma/shared';
import { City3D, spinCity, tiltCity } from './city3d/City3D';
import type { Bubble } from './city3d/Landmark';
import { BuildingPanel } from './ui/BuildingPanel';
import { Logo } from './ui/Logo';
import { PocketMA } from './ui/PocketMA';
import { RadioDock, RadioProvider } from './ui/Radio';
import { FriendsPanel } from './ui/Friends';
import { MissionPill } from './ui/HQ';
import { BedtimePill } from './ui/Bedroom';
import type { Actor } from './city3d/Cast';
import { fetchNotifications, markSeen, progressChanged } from './ui/api';
import { BellButton, NotificationsPanel, useNotifications } from './ui/Notifications';
import { LevelButton, ProfilePanel, useProfile } from './ui/Profile';
import type { NotificationsState, Profile } from '@ma/shared';

const isPhone = () => window.matchMedia('(max-width: 700px)').matches;

export function App() {
  const [view, setView] = useState<'city' | 'pocket'>(isPhone() ? 'pocket' : 'city');
  // `?open=<building-id>` opens a building straight away (deep links from notifications).
  const [open, setOpen] = useState<BuildingId | null>(() => {
    const id = new URLSearchParams(location.search).get('open');
    return id && id in BUILDINGS ? (id as BuildingId) : null;
  });
  const [friends, setFriends] = useState(() => new URLSearchParams(location.search).get('open') === 'friends');
  const [sheet, setSheet] = useState<'notifications' | 'profile' | null>(() => {
    const o = new URLSearchParams(location.search).get('open');
    return o === 'notifications' || o === 'profile' ? o : null;
  });
  const notes = useNotifications();
  const { profile } = useProfile();
  const top = { notes: notes.state, profile, onBell: () => setSheet('notifications'), onLevel: () => setSheet('profile') };

  return (
    <RadioProvider>
      {view === 'city' ? (
        <CityView onOpen={setOpen} onPocket={() => setView('pocket')} onFriends={() => setFriends(true)} top={top} />
      ) : (
        <PocketMA onOpen={setOpen} onShowCity={() => setView('city')} top={top} />
      )}
      <RadioDock />
      <MissionPill onOpen={() => setOpen('hq')} />
      <BedtimePill onOpen={() => setOpen('bedroom')} />
      {open && <BuildingPanel id={open} level={profile?.level ?? 1} onClose={() => { setOpen(null); progressChanged(); }} />}
      {sheet === 'notifications' && <NotificationsPanel state={notes.state} reload={notes.reload} onClose={() => setSheet(null)} onOpen={setOpen} />}
      {sheet === 'profile' && <ProfilePanel profile={profile} onClose={() => setSheet(null)} />}
      {friends && <FriendsPanel onClose={() => setFriends(false)} />}
    </RadioProvider>
  );
}

export interface TopBar { notes: NotificationsState | null; profile: Profile | null; onBell: () => void; onLevel: () => void }

function CityView({ onOpen, onPocket, onFriends, top }: { onOpen: (id: BuildingId) => void; onPocket: () => void; onFriends: () => void; top: TopBar }) {
  const [clock, setClock] = useState(() => new Date());
  const [banners, setBanners] = useState<string[]>([]);
  const [bubbles, setBubbles] = useState<Partial<Record<BuildingId, Bubble>>>({});
  const [touring, setTouring] = useState<Actor | null>(null);
  const bannerDone = useCallback(() => setBanners((b) => b.slice(1)), []);
  useEffect(() => {
    const on = (e: Event) => setTouring((e as CustomEvent<Actor | null>).detail);
    window.addEventListener('ma-tour', on);
    return () => window.removeEventListener('ma-tour', on);
  }, []);
  const hourOverride = useMemo(() => {
    const h = new URLSearchParams(location.search).get('hour');
    return h !== null ? Number(h) : undefined;
  }, []);

  useEffect(() => {
    let alive = true;
    const h = new Date().getHours();
    setBanners([h < 12 ? 'Good morning, Anna! ☀️' : h < 18 ? 'Good afternoon, Anna! 💖' : 'Good evening, Anna! 🌙']);
    const pull = () => fetchNotifications().then((list) => {
      if (!alive) return;
      for (const n of list) {
        if (n.kind === 'plane') {
          setBanners((b) => [...b, n.text]);
          markSeen(n.id);
        } else if (n.kind === 'bubble' && n.buildingId) {
          const id = n.buildingId;
          setBubbles((prev) => ({
            ...prev,
            [id]: {
              text: n.text,
              onTap: () => {
                setBubbles(({ [id]: _gone, ...rest }) => rest);
                markSeen(n.id);
                onOpen(id);
              },
            },
          }));
        }
      }
    });
    pull();
    // Keep listening while the city is open (wind-down nudges, a broadcast becoming ready).
    const poll = setInterval(pull, 60_000);
    const t = setInterval(() => setClock(new Date()), 30_000);
    return () => {
      alive = false;
      clearInterval(t);
      clearInterval(poll);
    };
  }, [onOpen]);

  return (
    <div className="city">
      <div className="city-canvas">
        <City3D
          onBuildingTap={onOpen}
          hourOverride={hourOverride}
          banner={banners[0] ?? null}
          onBannerDone={bannerDone}
          bubbles={bubbles}
          lite={isPhone() || new URLSearchParams(location.search).get('quality') === 'low'}
        />
      </div>
      <header className="hud">
        <div className="hud-logo">
          <Logo />
        </div>
        <div className="hud-clock">
          {clock.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} ·{' '}
          {clock.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
        </div>
        <div className="hud-right">
          <LevelButton profile={top.profile} onClick={top.onLevel} />
          <BellButton state={top.notes} onClick={top.onBell} />
          <button className="hud-btn hud-btn-friends" onClick={onFriends}>
            👯‍♀️ Friends
          </button>
          <button className="hud-btn" onClick={onPocket}>
            📱 Pocket
          </button>
        </div>
      </header>
      <div className="hud-spin" aria-label="Rotate the city">
        {([-1, 1] as const).map((d) => (
          <button
            key={d}
            className="hud-spin-btn"
            aria-label={d < 0 ? 'Rotate left' : 'Rotate right'}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              spinCity(d);
            }}
            onPointerUp={() => spinCity(0)}
            onPointerCancel={() => spinCity(0)}
          >
            {d < 0 ? '⟲' : '⟳'}
          </button>
        ))}
      </div>
      {touring && (
        <button key={touring.key} className="tour-caption" onClick={() => (touring.friend ? onFriends() : onOpen(touring.building))}>
          <span className="tour-cam">🎬</span>
          <span>
            <strong>{touring.name}</strong> {touring.friend ? `· ${touring.doing}` : touring.doing}
          </span>
          <small>{touring.friend ? 'Your friend · tap to see friends' : `Tap to visit the ${BUILDINGS[touring.building].name}`}</small>
        </button>
      )}
      <div className="hud-spin hud-tilt" aria-label="Tilt the view">
        {([-1, 1] as const).map((d) => (
          <button
            key={d}
            className="hud-spin-btn"
            aria-label={d < 0 ? 'Tilt towards a top-down view' : 'Tilt towards street level'}
            title={d < 0 ? 'Look down from above (W / ↑)' : 'Tilt down to street level (S / ↓)'}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              tiltCity(d);
            }}
            onPointerUp={() => tiltCity(0)}
            onPointerCancel={() => tiltCity(0)}
          >
            {d < 0 ? '⤒' : '⤓'}
          </button>
        ))}
      </div>
      <div className="hud-hint">
        ✦ Drag to move · Q/E or swipe sideways to rotate · W/S or shift-drag to tilt · scroll or pinch to zoom · tap a building ✦
      </div>
    </div>
  );
}
