import { BUILDINGS, type BuildingId } from '@ma/shared';
import { PERSONAS } from './personas';
import { Logo } from './Logo';
import type { TopBar } from '../App';
import { BellButton } from './Notifications';
import { LevelButton } from './Profile';

/** Phone layout: only the buildings Anna uses on the go. */
export function PocketMA({ onOpen, onShowCity, top }: { onOpen: (id: BuildingId) => void; onShowCity: () => void; top: TopBar }) {
  const items = Object.values(BUILDINGS)
    .filter((b) => b.onPhone)
    .sort((a, b) => a.phase - b.phase);
  const now = new Date();
  const hello = now.getHours() < 12 ? 'Good morning' : now.getHours() < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="pocket">
      <header className="pocket-header">
        <div className="pocket-top">
          <Logo size={30} />
          <div className="pocket-top-btns">
            <LevelButton profile={top.profile} onClick={top.onLevel} />
            <BellButton state={top.notes} onClick={top.onBell} />
          </div>
        </div>
        <div className="pocket-date">
          {now.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
        </div>
        <h1>{hello}, Anna ✨</h1>
      </header>
      <div className="pocket-grid">
        {items.map((b) => (
          <button key={b.id} className={`pocket-card district-${b.district}`} onClick={() => onOpen(b.id)}>
            <span className="pocket-emoji">{b.emoji}</span>
            <span className="pocket-name">{b.name}</span>
            <span className="pocket-tag">{PERSONAS[b.id].role}</span>
            {b.phase > 1 && <span className="pocket-soon">Soon</span>}
          </button>
        ))}
      </div>
      <button className="pocket-city" onClick={onShowCity}>
        🏙️ Visit the city
      </button>
    </div>
  );
}
