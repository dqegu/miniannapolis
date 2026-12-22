import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CalendarEvent, CalendarResponse, CalendarSourceId, DayPlan, PlanPriority, PlanStats } from '@ma/shared';
import { addEvent, deleteEvent, getCalendar, getPlan, getPlanStats, getTownHall, savePlan, syncCalendar } from './api';

// ---------------------------------------------------------------- date helpers (local time)

const pad = (n: number) => String(n).padStart(2, '0');
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const dayStart = (date: string) => new Date(`${date}T00:00:00`);
const addDays = (date: string, n: number) => {
  const d = dayStart(date);
  d.setDate(d.getDate() + n);
  return ymd(d);
};
const hm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const fromMinutes = (m: number) => `${pad(Math.floor(m / 60) % 24)}:${pad(m % 60)}`;
const prettyDay = (date: string) => {
  const today = ymd(new Date());
  if (date === today) return 'Today';
  if (date === addDays(today, 1)) return 'Tomorrow';
  if (date === addDays(today, -1)) return 'Yesterday';
  return dayStart(date).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
};
const dur = (min: number) => (min >= 60 ? `${Math.floor(min / 60)}h${min % 60 ? ` ${min % 60}m` : ''}` : `${min}m`);

const SOURCE_LABEL: Record<CalendarSourceId, string> = { icloud: 'iCloud', 'outlook-personal': 'Outlook', 'outlook-uni': 'Uni' };

/** The day's timed events as [start, end] minutes from midnight (clipped to the day). */
function busyMinutes(events: CalendarEvent[], date: string): Array<[number, number, CalendarEvent]> {
  const s0 = dayStart(date).getTime();
  return events
    .filter((e) => !e.allDay)
    .map((e) => [Math.max(0, (new Date(e.start).getTime() - s0) / 6e4), Math.min(1440, (new Date(e.end).getTime() - s0) / 6e4), e] as [number, number, CalendarEvent])
    .filter(([a, b]) => b > a)
    .sort((a, b) => a[0] - b[0]);
}

/** Free gaps of at least `min` minutes between wake and 22:00. */
function freeGaps(busy: Array<[number, number, unknown]>, wake: string, min = 30): Array<[number, number]> {
  const gaps: Array<[number, number]> = [];
  let cursor = minutesOf(wake) + 60; // an hour to get ready
  const endOfDay = 22 * 60;
  for (const [a, b] of busy) {
    if (a - cursor >= min) gaps.push([cursor, Math.min(a, endOfDay)]);
    cursor = Math.max(cursor, b);
  }
  if (endOfDay - cursor >= min) gaps.push([cursor, endOfDay]);
  return gaps.filter(([a, b]) => b - a >= min);
}

function useDay(date: string) {
  const [cal, setCal] = useState<CalendarResponse | null>(null);
  const [plan, setPlan] = useState<DayPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setError(null);
      const from = dayStart(date), to = dayStart(addDays(date, 1));
      const [c, p] = await Promise.all([getCalendar(from, to), getPlan(date)]);
      setCal(c);
      setPlan(p);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the MiniAnnapolis server');
    }
  }, [date]);
  useEffect(() => {
    setCal(null);
    setPlan(null);
    load();
  }, [load]);
  return { cal, plan, setPlan, error, reload: load };
}

// ---------------------------------------------------------------- panel

export function ClockTower() {
  const now = new Date();
  // Afternoon and evening: plan tomorrow. Morning: plan today.
  const ritualDate = now.getHours() >= 14 ? addDays(ymd(now), 1) : ymd(now);
  const [tab, setTab] = useState<'day' | 'plan'>(() => (new URLSearchParams(location.search).get('tab') === 'plan' ? 'plan' : 'day'));
  const [date, setDate] = useState(() => new URLSearchParams(location.search).get('day') ?? ymd(now));
  const [planDate, setPlanDate] = useState(ritualDate);
  const [stats, setStats] = useState<PlanStats | null>(null);
  useEffect(() => {
    getPlanStats().then(setStats, () => undefined);
  }, [tab]);

  return (
    <div className="ct">
      <div className="ct-tabs" role="tablist">
        <button role="tab" aria-selected={tab === 'day'} className={tab === 'day' ? 'is-on' : ''} onClick={() => setTab('day')}>
          🗓️ My day
        </button>
        <button role="tab" aria-selected={tab === 'plan'} className={tab === 'plan' ? 'is-on' : ''} onClick={() => setTab('plan')}>
          ✨ Plan {planDate === ymd(now) ? 'today' : 'tomorrow'}
        </button>
      </div>
      {stats && <StatsBar stats={stats} />}
      {tab === 'day' ? (
        <DayView
          date={date}
          setDate={setDate}
          onPlan={(d) => {
            setPlanDate(d);
            setTab('plan');
          }}
        />
      ) : (
        <PlanRitual
          key={planDate}
          date={planDate}
          onDone={(s) => {
            setStats(s);
            setDate(planDate);
          }}
          onSeeDay={() => {
            setDate(planDate);
            setTab('day');
          }}
        />
      )}
    </div>
  );
}

function StatsBar({ stats }: { stats: PlanStats }) {
  const { morning, evening } = stats.experiment;
  const pct = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)}%`);
  return (
    <div className="ct-stats">
      <span className="ct-streak">{stats.streak ? `🔥 ${stats.streak} day${stats.streak === 1 ? '' : 's'} planned in a row` : '🔥 Plan a day to start your streak'}</span>
      <span className="ct-exp" title="How much of your top 3 you finish, depending on when you planned">
        ☀️ morning {pct(morning.completion)} <small>({morning.days}d)</small> · 🌙 evening {pct(evening.completion)} <small>({evening.days}d)</small>
      </span>
    </div>
  );
}

// ---------------------------------------------------------------- day view

function DayView({ date, setDate, onPlan }: { date: string; setDate: (d: string) => void; onPlan: (d: string) => void }) {
  const { cal, plan, setPlan, error, reload } = useDay(date);
  const [syncing, setSyncing] = useState(false);
  const [adding, setAdding] = useState(false);

  const sync = async () => {
    setSyncing(true);
    try {
      await syncCalendar();
      await reload();
    } finally {
      setSyncing(false);
    }
  };

  const toggle = async (i: number) => {
    if (!plan) return;
    const priorities = plan.priorities.map((p, j) => (j === i ? { ...p, done: !p.done } : p));
    setPlan({ ...plan, priorities });
    setPlan(await savePlan(date, { priorities }));
  };

  const events = cal?.events ?? [];
  const allDay = events.filter((e) => e.allDay);
  const busy = busyMinutes(events, date);
  const blocks = (plan?.priorities ?? []).filter((p) => p.start && p.minutes);
  // Merge events, priority blocks and free gaps into one timeline.
  const rows = useMemo(() => {
    type Row = { at: number; kind: 'event'; e: CalendarEvent; a: number; b: number } | { at: number; kind: 'block'; p: PlanPriority; a: number; b: number } | { at: number; kind: 'free'; a: number; b: number };
    const out: Row[] = busy.map(([a, b, e]) => ({ at: a, kind: 'event' as const, e, a, b }));
    for (const p of blocks) {
      const a = minutesOf(p.start!);
      out.push({ at: a, kind: 'block', p, a, b: a + p.minutes! });
    }
    const taken = [...busy.map(([a, b]) => [a, b, null] as [number, number, null]), ...blocks.map((p) => [minutesOf(p.start!), minutesOf(p.start!) + p.minutes!, null] as [number, number, null])].sort((x, y) => x[0] - y[0]);
    for (const [a, b] of freeGaps(taken, plan?.wake ?? '06:00', 45)) out.push({ at: a, kind: 'free', a, b });
    return out.sort((x, y) => x.at - y.at || (x.kind === 'free' ? 1 : -1));
  }, [busy, blocks, plan?.wake]);

  return (
    <div className="ct-day">
      <div className="ct-daynav">
        <button className="ct-round" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day">‹</button>
        <div className="ct-dayname">
          <strong>{prettyDay(date)}</strong>
          {/^(To|Yes)/.test(prettyDay(date)) && <span>{dayStart(date).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'long' })}</span>}
        </div>
        <button className="ct-round" onClick={() => setDate(addDays(date, 1))} aria-label="Next day">›</button>
        {date !== ymd(new Date()) && <button className="ct-chipbtn" onClick={() => setDate(ymd(new Date()))}>Today</button>}
      </div>

      {cal && (
        <div className="ct-sources">
          {cal.sources.map((s) => (
            <span key={s.id} className={`ct-src src-${s.id} ${s.ok ? '' : 'is-bad'}`} title={s.error ?? `${s.events} events synced`}>
              {s.ok ? '✓' : '⚠'} {s.name}
            </span>
          ))}
          <button className="ct-sync" onClick={sync} disabled={syncing} title={cal.syncedAt ? `Synced ${new Date(cal.syncedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : ''}>
            {syncing ? '…' : '↻'}
          </button>
        </div>
      )}
      {error && <p className="ct-error">⚠ {error}. Is the server running?</p>}

      {plan && (plan.priorities.length ? (
        <div className="ct-card ct-top3">
          <div className="ct-card-title">⭐ Top {plan.priorities.length}</div>
          {plan.priorities.map((p, i) => (
            <label key={i} className={`ct-check ${p.done ? 'is-done' : ''}`}>
              <input type="checkbox" checked={p.done} onChange={() => toggle(i)} />
              <span className="ct-box" aria-hidden>{p.done ? '♥' : ''}</span>
              <span className="ct-check-text">{p.text}</span>
              {p.start && <span className="ct-when">{p.start}</span>}
            </label>
          ))}
          <div className="ct-sleep">⏰ wake {plan.wake} · 🌙 bed {plan.bed}</div>
        </div>
      ) : (
        date >= ymd(new Date()) && date <= addDays(ymd(new Date()), 1) && (
          <button className="ct-cta" onClick={() => onPlan(date)}>
            ✨ Plan {prettyDay(date).toLowerCase()} with me
          </button>
        )
      ))}

      {allDay.length > 0 && (
        <div className="ct-allday">
          {allDay.map((e) => (
            <span key={e.id} className={`ct-pill src-${e.sources[0]}`}>{e.title}</span>
          ))}
        </div>
      )}

      {!cal && !error && <p className="ct-muted">Loading your calendars…</p>}
      {cal && rows.length === 0 && allDay.length === 0 && <p className="ct-muted">Nothing on. A whole free day ✨</p>}

      <ol className="ct-timeline">
        {rows.map((r, i) =>
          r.kind === 'free' ? (
            <li key={`f${i}`} className="ct-free">
              ✦ free {fromMinutes(r.a)}–{fromMinutes(r.b)} · {dur(r.b - r.a)}
            </li>
          ) : r.kind === 'block' ? (
            <li key={`b${i}`} className="ct-item ct-block">
              <span className="ct-time">{fromMinutes(r.a)}<br /><small>{fromMinutes(r.b)}</small></span>
              <span className="ct-body"><strong>★ {r.p.text}</strong><small>Focus block · {dur(r.b - r.a)}</small></span>
            </li>
          ) : (
            <li key={r.e.id} className={`ct-item src-${r.e.sources[0]}`}>
              <span className="ct-time">{fromMinutes(Math.round(r.a))}<br /><small>{fromMinutes(Math.round(r.b))}</small></span>
              <span className="ct-body">
                <strong>{r.e.title}</strong>
                <small>
                  {r.e.sources.map((s) => SOURCE_LABEL[s]).join(' + ')}
                  {r.e.calendarName && r.e.sources[0] === 'icloud' ? ` · ${r.e.calendarName}` : ''}
                  {r.e.recurring ? ' · repeats' : ''}
                  {r.e.location ? ` · ${r.e.location}` : ''}
                </small>
              </span>
              {r.e.href && (
                <button
                  className="ct-del"
                  aria-label="Delete event"
                  title="Delete from iCloud Home"
                  onClick={async () => {
                    if (!confirm(`Delete “${r.e.title}” from your iCloud calendar${r.e.recurring ? ' (all repeats)' : ''}?`)) return;
                    await deleteEvent(r.e.href!);
                    await reload();
                  }}
                >
                  ✕
                </button>
              )}
            </li>
          ),
        )}
      </ol>

      {adding ? (
        <AddEvent date={date} onClose={() => setAdding(false)} onAdded={reload} />
      ) : (
        <button className="ct-add" onClick={() => setAdding(true)}>＋ Add to my calendar</button>
      )}
    </div>
  );
}

function AddEvent({ date, onClose, onAdded }: { date: string; onClose: () => void; onAdded: () => Promise<void> }) {
  const [title, setTitle] = useState('');
  const [start, setStart] = useState('09:00');
  const [end, setEnd] = useState('10:00');
  const [allDay, setAllDay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    if (!title.trim()) return;
    setBusy(true);
    setErr(null);
    try {
      await addEvent(
        allDay
          ? { title, start: date, end: addDays(date, 1), allDay: true }
          : { title, start: new Date(`${date}T${start}:00`).toISOString(), end: new Date(`${date}T${end}:00`).toISOString() },
      );
      await onAdded();
      onClose();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not add it');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="ct-card ct-form">
      <input className="ct-input" placeholder="What's happening?" value={title} autoFocus onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && submit()} />
      <div className="ct-row">
        <label className="ct-toggle"><input type="checkbox" checked={allDay} onChange={(e) => setAllDay(e.target.checked)} /> All day</label>
        {!allDay && (
          <>
            <input className="ct-input ct-time-in" type="time" value={start} onChange={(e) => setStart(e.target.value)} />
            <span>–</span>
            <input className="ct-input ct-time-in" type="time" value={end} onChange={(e) => setEnd(e.target.value)} />
          </>
        )}
      </div>
      {err && <p className="ct-error">⚠ {err}</p>}
      <div className="ct-row">
        <button className="ct-btn" onClick={submit} disabled={busy || !title.trim()}>{busy ? 'Adding…' : 'Add to iCloud Home'}</button>
        <button className="ct-link" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- planning ritual

const STEP_TALK = [
  'Let’s look at what’s already on.',
  'What three things would make this day a win? Keep them small enough to finish.',
  'Give each one a slot. A plan with times is a plan you’ll actually do.',
  'Last thing: when are we waking up? Future you at 6am says thank you.',
];
const DURATIONS = [30, 45, 60, 90, 120];

function PlanRitual({ date, onDone, onSeeDay }: { date: string; onDone: (s: PlanStats) => void; onSeeDay: () => void }) {
  const { cal, plan, error } = useDay(date);
  const [step, setStep] = useState(0);
  // This week's unfinished sprint actions, offered as ideas for the top 3.
  const [sprintIdeas, setSprintIdeas] = useState<string[]>([]);
  useEffect(() => {
    getTownHall().then((t) => {
      if (!t.sprint || date < t.sprint.start || date > t.sprint.end) return;
      const wk = Math.floor(Math.round((dayStart(date).getTime() - dayStart(t.sprint.start).getTime()) / 864e5) / 7) + 1;
      setSprintIdeas(t.actions.filter((a) => a.week === wk && !a.done).map((a) => a.title));
    }, () => undefined);
  }, [date]);
  const [items, setItems] = useState<PlanPriority[]>([]);
  const [wake, setWake] = useState('06:00');
  const [bed, setBed] = useState('22:00');
  const [toCalendar, setToCalendar] = useState(true);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!plan) return;
    const base = plan.priorities.length ? plan.priorities : [];
    setItems([...base, ...Array.from({ length: Math.max(0, 3 - base.length) }, () => ({ text: '', done: false, start: null, minutes: 60 }))]);
    setWake(plan.wake);
    setBed(plan.bed);
    if (plan.plannedAt) setDone(true);
  }, [plan]);

  const events = cal?.events ?? [];
  const busy = busyMinutes(events, date);
  const gaps = freeGaps(busy, wake, 30);
  const freeTotal = gaps.reduce((s, [a, b]) => s + b - a, 0);
  const filled = items.filter((p) => p.text.trim());
  const update = (i: number, patch: Partial<PlanPriority>) => setItems((xs) => xs.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const clash = (p: PlanPriority) => {
    if (!p.start || !p.minutes) return null;
    const a = minutesOf(p.start), b = a + p.minutes;
    return busy.find(([x, y]) => x < b && y > a)?.[2] ?? null;
  };

  const save = async () => {
    setSaving(true);
    setErr(null);
    try {
      const priorities = filled.map((p) => ({ ...p, text: p.text.trim() }));
      await savePlan(date, { priorities, wake, bed, ritual: true });
      if (toCalendar) {
        for (const p of priorities.filter((x) => x.start && x.minutes)) {
          const s = new Date(`${date}T${p.start}:00`);
          await addEvent({ title: `★ ${p.text}`, start: s.toISOString(), end: new Date(s.getTime() + p.minutes! * 6e4).toISOString() });
        }
      }
      onDone(await getPlanStats());
      setDone(true);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not save');
    } finally {
      setSaving(false);
    }
  };

  if (error) return <p className="ct-error">⚠ {error}. Is the server running?</p>;
  if (!cal || !plan) return <p className="ct-muted">Getting your day ready…</p>;

  if (done) {
    return (
      <div className="ct-done">
        <div className="ct-done-burst">✨🗓️✨</div>
        <h4>{prettyDay(date)} is planned!</h4>
        <ol className="ct-done-list">
          {(plan.plannedAt ? plan.priorities : filled).map((p, i) => (
            <li key={i}>{p.text}{p.start ? <small> · {p.start}</small> : null}</li>
          ))}
        </ol>
        <p className="ct-muted">⏰ Wake {wake} · 🌙 Lights out {bed}</p>
        <div className="ct-row">
          <button className="ct-btn" onClick={onSeeDay}>See my day</button>
          <button className="ct-link" onClick={() => { setDone(false); setStep(1); }}>Edit plan</button>
        </div>
      </div>
    );
  }

  return (
    <div className="ct-ritual">
      <div className="ct-steps">
        {['Look', 'Top 3', 'Times', 'Sleep'].map((s, i) => (
          <button key={s} className={`ct-step ${i === step ? 'is-on' : ''} ${i < step ? 'is-past' : ''}`} onClick={() => setStep(i)}>
            {i < step ? '♥' : i + 1} <span>{s}</span>
          </button>
        ))}
      </div>
      <div className="speech ct-talk">
        <div className="speech-avatar" aria-hidden>👩🏾</div>
        <div>
          <div className="speech-name">Timekeeper Anna · planning {prettyDay(date).toLowerCase()}</div>
          <div className="speech-text">{STEP_TALK[step]}</div>
        </div>
      </div>

      {step === 0 && (
        <div className="ct-card">
          <div className="ct-glance">
            <div><strong>{busy.length}</strong><span>event{busy.length === 1 ? '' : 's'}</span></div>
            <div><strong>{busy.length ? fromMinutes(Math.round(busy[0][0])) : '–'}</strong><span>first thing</span></div>
            <div><strong>{dur(freeTotal)}</strong><span>free time</span></div>
          </div>
          <ul className="ct-mini">
            {events.filter((e) => e.allDay).map((e) => <li key={e.id}>📌 {e.title}</li>)}
            {busy.map(([a, b, e]) => (
              <li key={e.id}><b>{fromMinutes(Math.round(a))}–{fromMinutes(Math.round(b))}</b> {e.title}</li>
            ))}
            {!events.length && <li>Nothing booked. The day is all yours ✨</li>}
          </ul>
        </div>
      )}

      {step === 1 && (
        <div className="ct-card">
          {items.map((p, i) => (
            <div key={i} className="ct-prio">
              <span className="ct-num">{i + 1}</span>
              <input
                className="ct-input"
                value={p.text}
                placeholder={['The one thing that matters most', 'Something that moves a goal forward', 'Something for you (gym, reading, rest)'][i] ?? 'Another win'}
                onChange={(e) => update(i, { text: e.target.value })}
              />
            </div>
          ))}
          {sprintIdeas.filter((t) => !items.some((p) => p.text === t)).length > 0 && (
            <div className="ct-sprintideas">
              <small>🏁 From this week’s sprint:</small>
              <div className="ct-suggest">
                {sprintIdeas.filter((t) => !items.some((p) => p.text === t)).map((t) => (
                  <button key={t} className="ct-chipbtn" onClick={() => {
                    const i = items.findIndex((p) => !p.text.trim());
                    if (i >= 0) update(i, { text: t });
                    else if (items.length < 5) setItems((xs) => [...xs, { text: t, done: false, start: null, minutes: 60 }]);
                  }}>＋ {t}</button>
                ))}
              </div>
            </div>
          )}
          {items.length < 5 && (
            <button className="ct-link" onClick={() => setItems((xs) => [...xs, { text: '', done: false, start: null, minutes: 60 }])}>＋ one more (max 5)</button>
          )}
        </div>
      )}

      {step === 2 && (
        <div className="ct-card">
          {filled.length === 0 && <p className="ct-muted">Add your top 3 first.</p>}
          {items.map((p, i) =>
            p.text.trim() ? (
              <div key={i} className="ct-slot">
                <div className="ct-slot-title">{p.text}</div>
                <div className="ct-row">
                  <input className="ct-input ct-time-in" type="time" value={p.start ?? ''} onChange={(e) => update(i, { start: e.target.value || null })} />
                  <select className="ct-input" value={p.minutes ?? 60} onChange={(e) => update(i, { minutes: Number(e.target.value) })}>
                    {DURATIONS.map((d) => <option key={d} value={d}>{dur(d)}</option>)}
                  </select>
                  {p.start && <button className="ct-link" onClick={() => update(i, { start: null })}>no time</button>}
                </div>
                <div className="ct-suggest">
                  {gaps.filter(([a, b]) => b - a >= (p.minutes ?? 60)).slice(0, 4).map(([a]) => (
                    <button key={a} className={`ct-chipbtn ${p.start === fromMinutes(a) ? 'is-on' : ''}`} onClick={() => update(i, { start: fromMinutes(a) })}>
                      {fromMinutes(a)}
                    </button>
                  ))}
                </div>
                {clash(p) && <p className="ct-warn">Overlaps “{clash(p)!.title}”</p>}
              </div>
            ) : null,
          )}
        </div>
      )}

      {step === 3 && (
        <div className="ct-card">
          <div className="ct-row ct-sleeprow">
            <label>⏰ Wake up <input className="ct-input ct-time-in" type="time" value={wake} onChange={(e) => {
              setWake(e.target.value);
              setBed(fromMinutes((minutesOf(e.target.value) + 24 * 60 - 8 * 60) % (24 * 60)));
            }} /></label>
            <label>🌙 Lights out <input className="ct-input ct-time-in" type="time" value={bed} onChange={(e) => setBed(e.target.value)} /></label>
          </div>
          <p className="ct-muted">
            {wake <= '06:00' ? 'Your 6am goal 💪 ' : ''}That’s {dur(((minutesOf(wake) - minutesOf(bed)) + 1440) % 1440)} of sleep. Phone down 30 minutes before.
          </p>
          {filled.some((p) => p.start) && (
            <label className="ct-toggle">
              <input type="checkbox" checked={toCalendar} onChange={(e) => setToCalendar(e.target.checked)} /> Add my time blocks to iCloud (Home)
            </label>
          )}
        </div>
      )}

      {err && <p className="ct-error">⚠ {err}</p>}
      <div className="ct-row ct-nav">
        {step > 0 && <button className="ct-link" onClick={() => setStep(step - 1)}>‹ Back</button>}
        <span style={{ flex: 1 }} />
        {step < 3 ? (
          <button className="ct-btn" onClick={() => setStep(step + 1)} disabled={step === 1 && !filled.length}>Next ›</button>
        ) : (
          <button className="ct-btn ct-btn-big" onClick={save} disabled={saving || !filled.length}>{saving ? 'Saving…' : 'Lock in my plan ✨'}</button>
        )}
      </div>
    </div>
  );
}
