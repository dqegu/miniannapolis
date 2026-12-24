import { BUILDINGS, type BuildingId } from '@ma/shared';
import { PERSONAS } from './personas';
import { ClockTower } from './ClockTower';
import { TownHall } from './TownHall';
import { RadioStation } from './Radio';
import { HQ } from './HQ';
import { NewsStudio } from './NewsStudio';
import { Bedroom } from './Bedroom';

export function BuildingPanel({ id, onClose }: { id: BuildingId; onClose: () => void }) {
  const b = BUILDINGS[id];
  const p = PERSONAS[id];
  const Built = id === 'clock-tower' ? ClockTower : id === 'town-hall' ? TownHall : id === 'radio' ? RadioStation : id === 'hq' ? HQ : id === 'news-studio' ? NewsStudio : id === 'bedroom' ? Bedroom : null;
  const built = !!Built;
  const status =
    b.phase === 1 ? 'Opening next: Phase 1' : `Under construction · opens in Phase ${b.phase}`;

  return (
    <div className="panel-backdrop" onClick={onClose}>
      <aside className={`panel district-${b.district} ${built ? 'panel-wide' : ''}`} onClick={(e) => e.stopPropagation()}>
        <button className="panel-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <div className="panel-title">
          <div className="panel-emoji">{b.emoji}</div>
          <h2>{b.name}</h2>
        </div>
        {built ? (
          <div className="panel-body">
            <p className="panel-tagline">{b.tagline}</p>
            {Built && <Built />}
          </div>
        ) : (
        <div className="panel-body">
          <p className="panel-tagline">{b.tagline}</p>
          <span className={`chip ${b.phase === 1 ? 'chip-next' : ''}`}>{status}</span>

          <div className="speech">
            <div className="speech-avatar" aria-hidden>
              👩🏾
            </div>
            <div>
              <div className="speech-name">{p.role}</div>
              <div className="speech-text">“{p.greeting}”</div>
            </div>
          </div>

          <h3>Coming to this building</h3>
          <ul className="coming">
            {p.coming.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
        )}
      </aside>
    </div>
  );
}
