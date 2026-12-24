import { BUILDINGS, UNLOCK_LEVEL, type BuildingId } from '@ma/shared';
import { PERSONAS } from './personas';
import { ClockTower } from './ClockTower';
import { TownHall } from './TownHall';
import { RadioStation } from './Radio';
import { HQ } from './HQ';
import { NewsStudio } from './NewsStudio';
import { Bedroom } from './Bedroom';

export function BuildingPanel({ id, level, onClose }: { id: BuildingId; level: number; onClose: () => void }) {
  const b = BUILDINGS[id];
  const p = PERSONAS[id];
  const Built = id === 'clock-tower' ? ClockTower : id === 'town-hall' ? TownHall : id === 'radio' ? RadioStation : id === 'hq' ? HQ : id === 'news-studio' ? NewsStudio : id === 'bedroom' ? Bedroom : null;
  const built = !!Built;
  const need = UNLOCK_LEVEL[id];
  const status = level >= need ? `Lv ${need} reached ✓ · being built` : `Under construction · unlocks at Lv ${need} (you're Lv ${level})`;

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
          <span className={`chip ${level >= need ? 'chip-next' : ''}`}>{status}</span>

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
