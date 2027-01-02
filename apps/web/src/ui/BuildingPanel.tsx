import { BUILDINGS, UNLOCK_LEVEL, type BuildingId, type Profile } from '@ma/shared';
import { PERSONAS } from './personas';
import { ClockTower } from './ClockTower';
import { TownHall } from './TownHall';
import { RadioStation } from './Radio';
import { HQ } from './HQ';
import { NewsStudio } from './NewsStudio';
import { Bedroom } from './Bedroom';
import { Gym } from './Gym';
import { Market } from './Market';
import { Restaurant } from './Restaurant';
import { Garden } from './Garden';

export function BuildingPanel({ id, profile, onClose }: { id: BuildingId; profile: Profile | null; onClose: () => void }) {
  const level = profile?.level ?? 1;
  const b = BUILDINGS[id];
  const p = PERSONAS[id];
  const Built = id === 'clock-tower' ? ClockTower : id === 'town-hall' ? TownHall : id === 'radio' ? RadioStation : id === 'hq' ? HQ : id === 'news-studio' ? NewsStudio : id === 'bedroom' ? Bedroom : id === 'gym' ? Gym : id === 'restaurant' ? Restaurant : id === 'market' ? Market : id === 'garden' ? Garden : null;
  const need = UNLOCK_LEVEL[id];
  // Built, but opens once you reach its level.
  const locked = !!Built && level < need;
  const built = !!Built && !locked;
  const xpToGo = profile ? profile.need - profile.into + Array.from({ length: Math.max(0, need - level - 1) }, (_, i) => 100 * (level + 1 + i)).reduce((a, b) => a + b, 0) : 0;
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
          {locked ? (
            <>
              <span className="chip chip-next">🔒 Ready and waiting · opens at Lv {need}</span>
              <p className="lock-note">You're Lv {level}, <b>{xpToGo} XP</b> away. Missions, routines, focus time, your day review and bedtime all earn XP. Tap ★ Lv to see how.</p>
            </>
          ) : (
            <span className={`chip ${level >= need ? 'chip-next' : ''}`}>{status}</span>
          )}

          <div className="speech">
            <div className="speech-avatar" aria-hidden>
              👩🏾
            </div>
            <div>
              <div className="speech-name">{p.role}</div>
              <div className="speech-text">“{p.greeting}”</div>
            </div>
          </div>

          <h3>{locked ? "What's inside" : 'Coming to this building'}</h3>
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
