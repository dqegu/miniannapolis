import { useEffect, useMemo, useState } from 'react';
import { BUILDINGS, type BuildingId } from '@ma/shared';
import { City3D, spinCity } from './city3d/City3D';
import type { Bubble } from './city3d/Landmark';
import { BuildingPanel } from './ui/BuildingPanel';
import { Logo } from './ui/Logo';
import { PocketMA } from './ui/PocketMA';
import { RadioDock, RadioProvider } from './ui/Radio';
import { fetchNotifications, markSeen } from './ui/api';

const isPhone = () => window.matchMedia('(max-width: 700px)').matches;

export function App() {
  const [view, setView] = useState<'city' | 'pocket'>(isPhone() ? 'pocket' : 'city');
  // `?open=<building-id>` opens a building straight away (deep links from notifications).
  const [open, setOpen] = useState<BuildingId | null>(() => {
    const id = new URLSearchParams(location.search).get('open');
    return id && id in BUILDINGS ? (id as BuildingId) : null;
  });

  return (
    <RadioProvider>
      {view === 'city' ? (
        <CityView onOpen={setOpen} onPocket={() => setView('pocket')} />
      ) : (
        <PocketMA onOpen={setOpen} onShowCity={() => setView('city')} />
      )}
      <RadioDock />
      {open && <BuildingPanel id={open} onClose={() => setOpen(null)} />}
    </RadioProvider>
  );
}

function CityView({ onOpen, onPocket }: { onOpen: (id: BuildingId) => void; onPocket: () => void }) {
  const [clock, setClock] = useState(() => new Date());
  const [banners, setBanners] = useState<string[]>([]);
  const [bubbles, setBubbles] = useState<Partial<Record<BuildingId, Bubble>>>({});
  const hourOverride = useMemo(() => {
    const h = new URLSearchParams(location.search).get('hour');
    return h !== null ? Number(h) : undefined;
  }, []);

  useEffect(() => {
    let alive = true;
    const h = new Date().getHours();
    setBanners([h < 12 ? 'Good morning, Anna! ☀️' : h < 18 ? 'Good afternoon, Anna! 💖' : 'Good evening, Anna! 🌙']);
    fetchNotifications().then((list) => {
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
    const t = setInterval(() => setClock(new Date()), 30_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [onOpen]);

  return (
    <div className="city">
      <div className="city-canvas">
        <City3D
          onBuildingTap={onOpen}
          hourOverride={hourOverride}
          banner={banners[0] ?? null}
          onBannerDone={() => setBanners((b) => b.slice(1))}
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
          <div className="hud-level" title="Levels arrive in Phase 3">
            ★ Lv 1
          </div>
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
      <div className="hud-hint">
        ✦ Drag to move · shift-drag, Q/E or swipe sideways to rotate · scroll or pinch to zoom · tap a building ✦
      </div>
    </div>
  );
}
