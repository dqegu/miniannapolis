import { useEffect, useState } from 'react';
import {
  BUILDINGS, CAST_POSES, HAIR_COLOURS, SKIN_TONES,
  type BuildingId, type Friend, type HairStyle, type NewFriend, type PersonLook,
} from '@ma/shared';
import { createFriend, deleteFriend, getFriends, updateFriend } from './api';
import { friendsChanged } from '../city3d/Cast';
import { visitActor } from '../city3d/City3D';

const CLOTHES = ['#ff5ca8', '#ff3d8b', '#ff8ac6', '#bfe6ff', '#5b8fd6', '#b79cff', '#7fd8c4', '#ffd95e', '#d9dce6', '#ffffff', '#2b2d3a', '#c0392b'];
const HAIR_STYLES: Array<{ id: HairStyle; label: string }> = [
  { id: 'long', label: 'Long' },
  { id: 'braids', label: 'Braids' },
  { id: 'afro', label: 'Afro' },
  { id: 'bun', label: 'Bun' },
  { id: 'bob', label: 'Bob' },
  { id: 'short', label: 'Short' },
];

const blankLook = (): PersonLook => ({
  skin: SKIN_TONES[3], hair: HAIR_COLOURS[0], hairStyle: 'long', top: '#bfe6ff', bottom: '#5b8fd6', flares: true, shoes: '#ffffff', glasses: false,
});
const blank = (): NewFriend => ({ name: '', look: blankLook(), place: 'town-hall', pose: 'waving', doing: '' });

/** A flat portrait of a friend, drawn from the same look as their 3D self. */
export function Avatar({ look, size = 64 }: { look: PersonLook; size?: number }) {
  const { skin, hair, hairStyle: h } = look;
  return (
    <svg className="fr-avatar" width={size} height={size * 1.2} viewBox="0 0 100 120" aria-hidden>
      {/* Hair behind the head */}
      {h === 'long' && <rect x="22" y="40" width="56" height="58" rx="14" fill={hair} />}
      {h === 'bob' && <rect x="21" y="38" width="58" height="36" rx="14" fill={hair} />}
      {h === 'afro' && <circle cx="50" cy="44" r="38" fill={hair} />}
      {h === 'bun' && <circle cx="50" cy="14" r="11" fill={hair} />}
      {h === 'braids' && [30, 40, 60, 70].map((x) => <rect key={x} x={x - 3} y="48" width="6" height="52" rx="3" fill={hair} />)}
      {/* Body */}
      {look.flares ? (
        <path d="M37 100 L63 100 L68 120 L32 120 Z" fill={look.bottom} />
      ) : (
        <path d="M37 100 L63 100 L72 116 L28 116 Z" fill={look.bottom} />
      )}
      <rect x="38" y="94" width="24" height="7" fill={skin} />
      <rect x="33" y="78" width="34" height="18" rx="7" fill={look.top} />
      <rect x="45" y="70" width="10" height="10" fill={skin} />
      {/* Head */}
      <circle cx="50" cy="48" r="26" fill={skin} />
      {h !== 'afro' && <path d="M23 50 A27 27 0 0 1 77 50 Q50 34 23 50 Z" fill={hair} />}
      {h === 'afro' && <path d="M24 46 Q50 22 76 46 Q50 34 24 46 Z" fill={hair} />}
      {/* Face */}
      {[40, 60].map((x) => (
        <g key={x}>
          <ellipse cx={x} cy="52" rx="6" ry="7.5" fill="#fff" />
          <ellipse cx={x} cy="53" rx="4" ry="5" fill="#5a3420" />
          <circle cx={x + 1.5} cy="50.5" r="1.4" fill="#fff" />
          {look.glasses && <circle cx={x} cy="52" r="8.5" fill="none" stroke="#2b2d3a" strokeWidth="2" />}
        </g>
      ))}
      <ellipse cx="50" cy="64" rx="5" ry="2.6" fill="#c25b7a" />
      <circle cx="24" cy="58" r="3" fill="none" stroke="#f2c14e" strokeWidth="1.6" />
      <circle cx="76" cy="58" r="3" fill="none" stroke="#f2c14e" strokeWidth="1.6" />
    </svg>
  );
}

function Swatches({ value, colours, onPick, label }: { value: string; colours: string[]; onPick: (c: string) => void; label: string }) {
  return (
    <div className="fr-swatches" role="radiogroup" aria-label={label}>
      {colours.map((c) => (
        <button
          key={c}
          type="button"
          role="radio"
          aria-checked={value === c}
          aria-label={c}
          className={value === c ? 'is-on' : ''}
          style={{ background: c }}
          onClick={() => onPick(c)}
        />
      ))}
      <label className="fr-custom" title="Pick any colour">
        🎨
        <input type="color" value={value} onChange={(e) => onPick(e.target.value)} />
      </label>
    </div>
  );
}

const PLACES = (Object.keys(BUILDINGS) as BuildingId[]).sort((a, b) => BUILDINGS[a].name.localeCompare(BUILDINGS[b].name));

function Editor({ initial, onSave, onCancel, onDelete }: {
  initial: NewFriend;
  onSave: (f: NewFriend) => Promise<void>;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [f, setF] = useState<NewFriend>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const look = (p: Partial<PersonLook>) => setF((x) => ({ ...x, look: { ...x.look, ...p } }));

  return (
    <form
      className="fr-editor"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setErr(null);
        try {
          await onSave(f);
        } catch (e2) {
          setErr((e2 as Error).message);
          setBusy(false);
        }
      }}
    >
      <div className="fr-editor-top">
        <Avatar look={f.look} size={92} />
        <div className="fr-fields">
          <label>
            Name
            <input className="ct-input" value={f.name} maxLength={40} placeholder="e.g. Wanjiru" onChange={(e) => setF({ ...f, name: e.target.value })} autoFocus />
          </label>
          <label>
            What do they do?
            <input
              className="ct-input"
              value={f.doing}
              maxLength={80}
              placeholder="e.g. studying medicine, my gym buddy"
              onChange={(e) => setF({ ...f, doing: e.target.value })}
            />
          </label>
        </div>
      </div>

      <div className="fr-row2">
        <label>
          Where they hang out in MA
          <select className="ct-input" value={f.place} onChange={(e) => setF({ ...f, place: e.target.value as BuildingId })}>
            {PLACES.map((id) => (
              <option key={id} value={id}>
                {BUILDINGS[id].emoji} {BUILDINGS[id].name}
              </option>
            ))}
          </select>
        </label>
        <label>
          What they're doing there
          <select className="ct-input" value={f.pose} onChange={(e) => setF({ ...f, pose: e.target.value as NewFriend['pose'] })}>
            {CAST_POSES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="ct-card-title">Their look</div>
      <div className="fr-look">
        <span>Skin</span>
        <Swatches label="Skin tone" value={f.look.skin} colours={SKIN_TONES} onPick={(skin) => look({ skin })} />
        <span>Hair</span>
        <div>
          <div className="fr-chips">
            {HAIR_STYLES.map((s) => (
              <button type="button" key={s.id} className={f.look.hairStyle === s.id ? 'is-on' : ''} onClick={() => look({ hairStyle: s.id })}>
                {s.label}
              </button>
            ))}
          </div>
          <Swatches label="Hair colour" value={f.look.hair} colours={HAIR_COLOURS} onPick={(hair) => look({ hair })} />
        </div>
        <span>Top</span>
        <Swatches label="Top colour" value={f.look.top} colours={CLOTHES} onPick={(top) => look({ top })} />
        <span>Bottoms</span>
        <div>
          <div className="fr-chips">
            <button type="button" className={f.look.flares ? 'is-on' : ''} onClick={() => look({ flares: true })}>
              Flares
            </button>
            <button type="button" className={!f.look.flares ? 'is-on' : ''} onClick={() => look({ flares: false })}>
              Mini skirt
            </button>
          </div>
          <Swatches label="Bottoms colour" value={f.look.bottom} colours={CLOTHES} onPick={(bottom) => look({ bottom })} />
        </div>
        <span>Shoes</span>
        <Swatches label="Shoes colour" value={f.look.shoes} colours={CLOTHES} onPick={(shoes) => look({ shoes })} />
        <span>Extras</span>
        <div className="fr-chips">
          <button type="button" className={f.look.glasses ? 'is-on' : ''} onClick={() => look({ glasses: !f.look.glasses })}>
            👓 Glasses
          </button>
        </div>
      </div>

      {err && <div className="radio-error">{err}</div>}
      <div className="fr-actions">
        {onDelete && (
          <button type="button" className="ct-link" onClick={onDelete}>
            Remove friend
          </button>
        )}
        <span style={{ flex: 1 }} />
        <button type="button" className="ct-link" onClick={onCancel}>
          Cancel
        </button>
        <button className="ct-btn" disabled={busy || !f.name.trim()}>
          {busy ? '…' : 'Save friend'}
        </button>
      </div>
    </form>
  );
}

/** The friends list and editor, opened from the 👯‍♀️ button. */
export function FriendsPanel({ onClose }: { onClose: () => void }) {
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [editing, setEditing] = useState<Friend | 'new' | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = () =>
    getFriends()
      .then((l) => {
        setFriends(l);
        setErr(null);
      })
      .catch(() => setErr("Couldn't reach the MiniAnnapolis server. Is it running?"));
  useEffect(() => {
    void load();
  }, []);

  const done = async () => {
    setEditing(null);
    await load();
    friendsChanged();
  };

  return (
    <div className="panel-backdrop" onClick={onClose}>
      <aside className="panel panel-wide district-productivity" onClick={(e) => e.stopPropagation()}>
        <button className="panel-close" onClick={onClose} aria-label="Close">
          ✕
        </button>
        <div className="panel-title">
          <div className="panel-emoji">👯‍♀️</div>
          <h2>Friends</h2>
        </div>
        <div className="panel-body">
          <p className="panel-tagline">Add your real-life friends: they'll live in MiniAnnapolis, doing their thing.</p>
          {err && <div className="radio-error">{err}</div>}

          {editing ? (
            <Editor
              initial={editing === 'new' ? blank() : { name: editing.name, look: editing.look, place: editing.place, pose: editing.pose, doing: editing.doing }}
              onCancel={() => setEditing(null)}
              onSave={async (f) => {
                if (editing === 'new') await createFriend(f);
                else await updateFriend(editing.id, f);
                await done();
              }}
              onDelete={
                editing === 'new'
                  ? undefined
                  : async () => {
                      if (!confirm(`Remove ${editing.name} from MiniAnnapolis?`)) return;
                      await deleteFriend(editing.id);
                      await done();
                    }
              }
            />
          ) : (
            <>
              <div className="fr-list">
                {friends?.map((f) => (
                  <div key={f.id} className="fr-card">
                    <Avatar look={f.look} size={58} />
                    <div className="fr-card-text">
                      <strong>{f.name}</strong>
                      {f.doing && <span>{f.doing}</span>}
                      <small>
                        {BUILDINGS[f.place].emoji} {BUILDINGS[f.place].name} · {CAST_POSES.find((p) => p.id === f.pose)?.label}
                      </small>
                    </div>
                    <div className="fr-card-actions">
                      <button
                        className="ct-link"
                        onClick={() => {
                          onClose();
                          visitActor(`friend-${f.id}`);
                        }}
                      >
                        Visit
                      </button>
                      <button className="ct-link" onClick={() => setEditing(f)}>
                        Edit
                      </button>
                    </div>
                  </div>
                ))}
                {friends && friends.length === 0 && <p className="radio-help">No friends in the city yet. Add your first one!</p>}
              </div>
              <button className="ct-add" onClick={() => setEditing('new')}>
                ＋ Add a friend
              </button>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
