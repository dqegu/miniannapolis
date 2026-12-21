import { useEffect, useRef, useState } from 'react';
import type { BuildingId } from '@ma/shared';
import { CityScene } from './city/CityScene';
import { BuildingPanel } from './ui/BuildingPanel';
import { PocketMA } from './ui/PocketMA';
import { fetchNotifications, markSeen } from './ui/api';

const isPhone = () => window.matchMedia('(max-width: 700px)').matches;

export function App() {
  const [view, setView] = useState<'city' | 'pocket'>(isPhone() ? 'pocket' : 'city');
  const [open, setOpen] = useState<BuildingId | null>(null);

  return (
    <>
      {view === 'city' ? (
        <CityView onOpen={setOpen} onPocket={() => setView('pocket')} />
      ) : (
        <PocketMA onOpen={setOpen} onShowCity={() => setView('city')} />
      )}
      {open && <BuildingPanel id={open} onClose={() => setOpen(null)} />}
    </>
  );
}

function CityView({ onOpen, onPocket }: { onOpen: (id: BuildingId) => void; onPocket: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const [clock, setClock] = useState(() => new Date());

  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const hourParam = params.get('hour');
    const scene = new CityScene({
      onBuildingTap: onOpen,
      hourOverride: hourParam !== null ? Number(hourParam) : undefined,
    });
    let alive = true;
    scene.mount(host.current!).then(async () => {
      if (!alive) return;
      const h = new Date().getHours();
      scene.flyBanner(h < 12 ? 'Good morning, Anna! ☀️' : h < 18 ? 'Good afternoon, Anna! 💖' : 'Good evening, Anna! 🌙');
      for (const n of await fetchNotifications()) {
        if (!alive) return;
        if (n.kind === 'plane') {
          scene.flyBanner(n.text);
          markSeen(n.id);
        } else if (n.kind === 'bubble' && n.buildingId) {
          const id = n.buildingId;
          scene.showBubble(id, n.text, () => {
            scene.hideBubble(id);
            markSeen(n.id);
            onOpen(id);
          });
        }
      }
    });
    const t = setInterval(() => setClock(new Date()), 30_000);
    return () => {
      alive = false;
      clearInterval(t);
      scene.destroy();
    };
  }, [onOpen]);

  return (
    <div className="city">
      <div ref={host} className="city-canvas" />
      <header className="hud">
        <div className="hud-logo">
          Mini<span>Annapolis</span>
        </div>
        <div className="hud-clock">
          {clock.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })} ·{' '}
          {clock.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}
        </div>
        <div className="hud-right">
          <div className="hud-level" title="Levels arrive in Phase 3">
            ⭐ Lv 1
          </div>
          <button className="hud-btn" onClick={onPocket}>
            📱 Pocket
          </button>
        </div>
      </header>
      <div className="hud-hint">Drag to explore · scroll or pinch to zoom · tap a building</div>
    </div>
  );
}
