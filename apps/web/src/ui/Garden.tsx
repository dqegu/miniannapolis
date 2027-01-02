import { useCallback, useEffect, useState } from 'react';
import { HABIT_AUTO, WAKE_GRACE_MIN } from '@ma/shared';
import type { GardenState, Habit, HabitAuto, HabitDay, HabitPeriod } from '@ma/shared';
import * as api from './api';

/** Seed to tree, as the streak grows. */
const PLANTS = ['🌰', '🌱', '🌿', '🪴', '🌷', '🌻', '🌳'];
const STAGE_NAME = ['Seed', 'Sprout', 'Seedling', 'Growing', 'Budding', 'Blooming', 'Full grown'];
const NEXT: Record<HabitPeriod, number[]> = { day: [1, 3, 7, 14, 30, 60], week: [1, 2, 4, 8, 12, 26] };
const EMOJIS = ['🌱', '💧', '📖', '🧘🏾‍♀️', '🚶🏾‍♀️', '🦷', '💊', '🍎', '✍️', '🎧', '📵', '🛏️', '🧴', '🎹', '🇫🇷', '☀️'];
const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');
const today = () => new Date().toLocaleDateString('en-CA');
const dayLetter = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'narrow' });
const dm = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const rhythm = (h: { target: number; period: HabitPeriod }) =>
  h.period === 'day' ? (h.target === 1 ? 'Every day' : `${h.target}× a day`) : `${h.target}× a week`;

function Gardener({ children }: { children: React.ReactNode }) {
  return (
    <div className="speech th-talk">
      <div className="speech-avatar" aria-hidden>👩🏾‍🌾</div>
      <div>
        <div className="speech-name">Gardener Anna</div>
        <div className="speech-text">{children}</div>
      </div>
    </div>
  );
}

export function Garden() {
  const [g, setG] = useState<GardenState | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const reload = useCallback(async () => {
    try {
      setG(await api.getGarden());
      setErr(null);
    } catch (e) {
      setErr(errMsg(e));
    }
  }, []);
  useEffect(() => { reload(); }, [reload]);
  // Garmin habits fill themselves in, so look again now and then.
  useEffect(() => {
    const t = setInterval(reload, 60_000);
    return () => clearInterval(t);
  }, [reload]);
  const act = useCallback(async (fn: () => Promise<unknown>) => {
    try {
      setErr(null);
      await fn();
      await reload();
      api.progressChanged();
    } catch (e) {
      setErr(errMsg(e));
    }
  }, [reload]);
  if (!g) return err ? <p className="ct-error">⚠ {err}. Is the server running?</p> : <p className="ct-muted">Watering the plants…</p>;
  const daily = g.habits.filter((h) => h.period === 'day');
  const doneToday = daily.filter((h) => h.now.done).length;
  const greeting = !g.habits.length
    ? 'Plant your first habits. Start with two or three: small and kept beats big and dropped. Garmin can look after some of them for you.'
    : daily.length && doneToday === daily.length
      ? `Every daily habit done today 🌸 ${g.habits.some((h) => h.streak >= 7) ? 'The garden is really growing.' : 'Keep going and they’ll start to bloom.'}`
      : `${daily.length ? `${doneToday} of ${daily.length} daily habit${daily.length === 1 ? '' : 's'} done today. ` : ''}${g.habits.length < g.max ? `Room for ${g.max - g.habits.length} more, but only when these feel easy.` : 'The garden’s full: five is plenty.'}`;
  return (
    <div className="ct gdn">
      <Gardener>{greeting}</Gardener>
      <div className="gdn-bed">
        {g.habits.map((h, i) => (
          <Plant key={h.id} h={h} open={open === h.id} onOpen={() => setOpen(open === h.id ? null : h.id)} act={act}
            first={i === 0} last={i === g.habits.length - 1} />
        ))}
        {Array.from({ length: g.max - g.habits.length }, (_, i) => (
          <button key={`plot${i}`} className="gdn-plot" onClick={() => setAdding(true)} disabled={adding}>
            <span>🟫</span><small>Empty plot</small>
          </button>
        ))}
      </div>
      {err && <p className="ct-error">⚠ {err}</p>}
      {g.habits.length < g.max && (adding
        ? <AddHabit g={g} act={act} onDone={() => setAdding(false)} />
        : <button className="ct-btn gdn-add" onClick={() => setAdding(true)}>＋ Plant a habit</button>)}
      <p className="ct-muted gdn-foot"><small>
        {g.garmin.connected
          ? `⌚ Garmin habits fill themselves in when the Gym syncs (every 30 minutes, 6am to 11pm)${g.garmin.lastSync ? `. Last sync ${new Date(g.garmin.lastSync).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : ''}.`
          : '⌚ Connect Garmin on the Gym’s Garmin tab and habits like waking up early fill themselves in.'}
        {g.garmin.connected && <> <button className="ct-link" onClick={() => act(api.garminSync)}>Sync now</button></>}
      </small></p>
    </div>
  );
}

// ---------------------------------------------------------------- one plant

function Plant({ h, open, onOpen, act, first, last }: { h: Habit; open: boolean; onOpen: () => void; act: (fn: () => Promise<unknown>) => Promise<void>; first: boolean; last: boolean }) {
  const week = h.period === 'week';
  const next = NEXT[h.period].find((n) => n > h.streak);
  const status = h.auto === 'wake'
    ? (h.now.unknown ? 'Waiting for Garmin' : h.now.done ? `${h.now.detail} ✓` : `${h.now.detail}: late today`)
    : week ? `${h.now.count} of ${h.target} this week` : h.target > 1 ? `${h.now.count} of ${h.target} today` : h.now.done ? 'Done today ✓' : 'Not yet today';
  return (
    <div className={`gdn-plant ${h.now.done ? 'is-done' : ''} ${open ? 'is-open' : ''}`}>
      <button className="gdn-plant-main" onClick={onOpen}>
        <span className={`gdn-pot stage-${h.stage}`} aria-hidden>{PLANTS[h.stage]}</span>
        <span className="gdn-plant-body">
          <strong>{h.emoji} {h.name}</strong>
          <small>{h.auto === 'wake' ? `Up by ${h.wakeBy}` : rhythm(h)}{h.auto ? ' · ⌚ Garmin' : ''}</small>
          <small className="gdn-status">{status}</small>
        </span>
        <span className="gdn-streak">
          <b>{h.streak > 0 ? `🔥${h.streak}` : '–'}</b>
          <small>{week ? (h.streak === 1 ? 'week' : 'weeks') : (h.streak === 1 ? 'day' : 'days')}</small>
        </span>
      </button>
      {week && <Progress count={h.now.count} target={h.target} />}
      {!h.auto && (
        <div className="gdn-tick">
          {(h.period === 'week' || h.target > 1) && <button className="gdn-minus" disabled={!h.now.count} onClick={() => act(() => api.tickHabit(h.id, -1))} aria-label="Undo one">−</button>}
          <button className={`gdn-check ${h.now.done ? 'is-on' : ''}`}
            onClick={() => act(() => (h.period === 'day' && h.target === 1 && h.now.done ? api.tickHabit(h.id, -1) : api.tickHabit(h.id, 1)))}
            disabled={h.period === 'day' && h.target > 1 && h.now.done}>
            {h.period === 'day' && h.target === 1 ? (h.now.done ? '✓ Done' : 'Tick') : h.now.done && h.period === 'day' ? '✓ Done' : '＋1'}
          </button>
        </div>
      )}
      <History h={h} act={act} />
      {open && <PlantDetails h={h} act={act} first={first} last={last} next={next} />}
    </div>
  );
}

function Progress({ count, target }: { count: number; target: number }) {
  return (
    <div className="gdn-progress">
      {Array.from({ length: Math.max(target, count) }, (_, i) => <span key={i} className={i < count ? 'is-on' : ''} />)}
    </div>
  );
}

/** The last 14 days (or 8 weeks). Hand-ticked daily habits can fill in the last week from here. */
function History({ h, act }: { h: Habit; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const week = h.period === 'week';
  const t = today();
  const weekAgo = new Date(Date.now() - 7 * 86400_000).toLocaleDateString('en-CA');
  return (
    <div className={`gdn-history ${week ? 'is-week' : ''}`}>
      {h.history.map((d: HabitDay) => {
        const editable = !h.auto && !week && h.target === 1 && d.key < t && d.key >= weekAgo && !d.unknown;
        const label = `${week ? `Week of ${dm(d.key)}` : dm(d.key)}: ${d.unknown ? 'no data' : d.done ? 'kept' : week || h.target > 1 ? `${d.count} of ${h.target}` : 'missed'}${d.detail && h.auto === 'wake' ? ` (${d.detail.toLowerCase()})` : ''}`;
        return (
          <button key={d.key} title={label} aria-label={label} disabled={!editable}
            className={`gdn-dot ${d.done ? 'is-on' : d.count > 0 ? 'is-part' : ''} ${d.unknown ? 'is-unknown' : ''} ${d.key === h.now.key ? 'is-now' : ''}`}
            onClick={() => editable && act(() => api.tickHabit(h.id, d.done ? -1 : 1, d.key))}>
            <small>{week ? dm(d.key).split(' ')[0] : dayLetter(d.key)}</small>
          </button>
        );
      })}
    </div>
  );
}

function PlantDetails({ h, act, first, last, next }: { h: Habit; act: (fn: () => Promise<unknown>) => Promise<void>; first: boolean; last: boolean; next?: number }) {
  const [name, setName] = useState(h.name);
  const [emoji, setEmoji] = useState(h.emoji);
  const [target, setTarget] = useState(String(h.target));
  const [period, setPeriod] = useState<HabitPeriod>(h.period);
  const [wakeBy, setWakeBy] = useState(h.wakeBy ?? '06:00');
  const unit = h.period === 'week' ? 'week' : 'day';
  return (
    <div className="gdn-details">
      <p className="ct-muted"><small>
        {STAGE_NAME[h.stage]}{next ? `: ${next - h.streak} more ${unit}${next - h.streak === 1 ? '' : 's'} in a row to grow` : ': fully grown 🌳'}.
        {' '}Best run: {h.best} {unit}{h.best === 1 ? '' : 's'}.
        {h.auto === 'wake' && ` Counts if Garmin sees you up by ${h.wakeBy} (up to ${WAKE_GRACE_MIN} minutes late is fine).`}
        {h.auto === 'strength' && ' Counts strength-training activities from Garmin, and any you log at the Gym.'}
      </small></p>
      <div className="ct-row gdn-edit">
        <input className="ct-input gdn-emoji" value={emoji} onChange={(e) => setEmoji(e.target.value)} aria-label="Emoji" />
        <input className="ct-input" value={name} onChange={(e) => setName(e.target.value)} aria-label="Name" />
      </div>
      {h.auto === 'wake' ? (
        <label className="kit-field">Up by <input className="ct-input" type="time" value={wakeBy} onChange={(e) => setWakeBy(e.target.value)} /></label>
      ) : (
        <Rhythm target={target} setTarget={setTarget} period={period} setPeriod={setPeriod} fixed={h.auto === 'strength'} />
      )}
      <div className="ct-row">
        <button className="ct-chipbtn" onClick={() => act(() => api.updateHabit(h.id, { name, emoji, target: Number(target) || 1, period, wakeBy }))}>Save</button>
        <button className="ct-link" disabled={first} onClick={() => act(() => api.moveHabit(h.id, -1))}>↑</button>
        <button className="ct-link" disabled={last} onClick={() => act(() => api.moveHabit(h.id, 1))}>↓</button>
        <button className="ct-link gym-danger" onClick={() => { if (confirm(`Take “${h.name}” out of the garden? Its history and XP stay.`)) act(() => api.removeHabit(h.id)); }}>Remove</button>
      </div>
    </div>
  );
}

function Rhythm({ target, setTarget, period, setPeriod, fixed }: { target: string; setTarget: (v: string) => void; period: HabitPeriod; setPeriod: (p: HabitPeriod) => void; fixed?: boolean }) {
  return (
    <div className="gdn-rhythm">
      {!fixed && (
        <button className={`goal-choice ${period === 'day' && target === '1' ? 'is-on' : ''}`} onClick={() => { setPeriod('day'); setTarget('1'); }}>
          <b>Every day</b>
        </button>
      )}
      <div className={`gdn-times ${!(period === 'day' && target === '1') || fixed ? 'is-on' : ''}`}>
        <input className="ct-input gym-num" inputMode="numeric" value={target} onChange={(e) => setTarget(e.target.value.replace(/\D/g, ''))} aria-label="How many times" />
        <span>×</span>
        {fixed ? <span>a week</span> : (
          <select className="ct-input" value={period} onChange={(e) => setPeriod(e.target.value as HabitPeriod)} aria-label="Per">
            <option value="day">a day</option>
            <option value="week">a week</option>
          </select>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- planting

function AddHabit({ g, act, onDone }: { g: GardenState; act: (fn: () => Promise<unknown>) => Promise<void>; onDone: () => void }) {
  const [kind, setKind] = useState<'own' | HabitAuto>('own');
  const [name, setName] = useState('');
  const [emoji, setEmoji] = useState('🌱');
  const [target, setTarget] = useState('1');
  const [period, setPeriod] = useState<HabitPeriod>('day');
  const [wakeBy, setWakeBy] = useState('06:00');
  const taken = new Set(g.habits.map((h) => h.auto).filter(Boolean));
  const autos = (Object.keys(HABIT_AUTO) as HabitAuto[]).filter((a) => !taken.has(a));
  const pick = (k: 'own' | HabitAuto) => {
    setKind(k);
    if (k !== 'own') {
      setName(k === 'wake' ? 'Wake up at 6' : HABIT_AUTO[k].name);
      setEmoji(HABIT_AUTO[k].emoji);
      setTarget(String(HABIT_AUTO[k].target));
      setPeriod(HABIT_AUTO[k].period);
    } else {
      setName('');
      setEmoji('🌱');
      setTarget('1');
      setPeriod('day');
    }
  };
  const plant = () => act(async () => {
    await api.createHabit(kind === 'own'
      ? { name, emoji, target: Number(target) || 1, period }
      : { auto: kind, name, emoji, target: Number(target) || 1, wakeBy });
    onDone();
  });
  return (
    <div className="ct-card gdn-new">
      <div className="ct-card-title">🌱 Plant a habit</div>
      <div className="goal-activity">
        <button className={`goal-choice ${kind === 'own' ? 'is-on' : ''}`} onClick={() => pick('own')}><b>✋ I tick it</b><small>Anything you want to do regularly</small></button>
        {autos.map((a) => (
          <button key={a} className={`goal-choice ${kind === a ? 'is-on' : ''}`} onClick={() => pick(a)} disabled={!g.garmin.connected}>
            <b>⌚ {HABIT_AUTO[a].emoji} {HABIT_AUTO[a].name}</b><small>{g.garmin.connected ? HABIT_AUTO[a].how : 'Connect Garmin at the Gym first'}</small>
          </button>
        ))}
      </div>
      <div className="ct-row gdn-edit">
        <input className="ct-input gdn-emoji" value={emoji} onChange={(e) => setEmoji(e.target.value)} aria-label="Emoji" />
        <input className="ct-input" placeholder="e.g. Read 10 pages, Drink water, Stretch" value={name} onChange={(e) => setName(e.target.value)} aria-label="Name" />
      </div>
      {kind === 'own' && (
        <div className="gdn-emojis">
          {EMOJIS.map((e) => <button key={e} className={emoji === e ? 'is-on' : ''} onClick={() => setEmoji(e)}>{e}</button>)}
        </div>
      )}
      {kind === 'wake'
        ? <label className="kit-field">Up by <input className="ct-input" type="time" value={wakeBy} onChange={(e) => setWakeBy(e.target.value)} /></label>
        : <Rhythm target={target} setTarget={setTarget} period={period} setPeriod={setPeriod} fixed={kind === 'strength'} />}
      <div className="ct-row">
        <button className="ct-btn" disabled={!name.trim()} onClick={plant}>Plant it</button>
        <button className="ct-link" onClick={onDone}>Cancel</button>
      </div>
    </div>
  );
}
