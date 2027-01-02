import { useCallback, useEffect, useRef, useState } from 'react';
import { MEAL_NAMES, MEAL_SLOTS } from '@ma/shared';
import type { DiaryDay, FoodHit, LogEntry, Macros, MealSlot, Recipe } from '@ma/shared';
import * as api from './api';

const today = () => new Date().toLocaleDateString('en-CA');
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('en-CA');
};
const longDate = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'short' });
const MEAL_EMOJI: Record<MealSlot, string> = { breakfast: '🥣', lunch: '🥗', dinner: '🍲', snack: '🍎' };
const KEYS: Array<keyof Macros> = ['kcal', 'protein', 'carbs', 'fat', 'fibre'];
const ZERO: Macros = { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 };
const scale = (m: Macros, f: number): Macros => Object.fromEntries(KEYS.map((k) => [k, m[k] * f])) as unknown as Macros;
const sum = (ms: Macros[]) => ms.reduce((a, m) => Object.fromEntries(KEYS.map((k) => [k, a[k] + m[k]])) as unknown as Macros, ZERO);
/** A meal slot that fits the time of day, for the + button. */
const mealNow = (): MealSlot => {
  const h = new Date().getHours();
  return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h < 17 ? 'snack' : 'dinner';
};
const errMsg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong');

export function Today({ recipes, onGoals, reloadKitchen }: { recipes: Recipe[]; onGoals: () => void; reloadKitchen: () => Promise<void> }) {
  const [date, setDate] = useState(today());
  const [day, setDay] = useState<DiaryDay | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState<MealSlot | null>(null);
  const reload = useCallback(async () => {
    try {
      setDay(await api.getDiary(date));
      setErr(null);
    } catch (e) {
      setErr(errMsg(e));
    }
  }, [date]);
  useEffect(() => { setAdding(null); reload(); }, [reload]);
  const act = async (fn: () => Promise<unknown>, kitchenToo = false) => {
    try {
      setErr(null);
      await fn();
      await reload();
      api.progressChanged();
      if (kitchenToo) await reloadKitchen();
    } catch (e) {
      setErr(errMsg(e));
    }
  };
  if (!day) return err ? <p className="ct-error">⚠ {err}</p> : <p className="ct-muted">Opening the food diary…</p>;
  const t = day.targets;
  const isToday = date === today();
  return (
    <>
      <div className="ct-card dia-top">
        <div className="kit-weeknav">
          <button className="ct-chipbtn" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day">◀</button>
          <strong>{isToday ? 'Today' : date === addDays(today(), -1) ? 'Yesterday' : longDate(date)}</strong>
          {isToday ? <small>{longDate(date)}</small> : <button className="ct-link" onClick={() => setDate(today())}>Back to today</button>}
          <button className="ct-chipbtn" onClick={() => setDate(addDays(date, 1))} aria-label="Next day" disabled={date >= addDays(today(), 7)}>▶</button>
        </div>
        <Budget totals={day.totals} t={t} />
        {!t && (
          <p className="ct-muted dia-setup">
            <small>Your targets aren’t set yet. </small>
            <button className="ct-link" onClick={onGoals}>🎯 Set up your goals</button>
          </p>
        )}
      </div>

      {MEAL_SLOTS.map((meal) => {
        const entries = day.entries.filter((e) => e.meal === meal);
        const planned = day.planned.filter((p) => p.slot === meal);
        const total = sum(entries.map((e) => e.macros));
        return (
          <div key={meal} className="ct-card dia-meal">
            <div className="dia-meal-head">
              <span className="ct-card-title">{MEAL_EMOJI[meal]} {MEAL_NAMES[meal]}</span>
              {entries.length > 0 && <small>{Math.round(total.kcal)} kcal · {Math.round(total.protein)}g P · {Math.round(total.fibre)}g fibre</small>}
            </div>
            {entries.length > 0 && (
              <ul className="dia-entries">
                {entries.map((e) => <EntryRow key={e.id} e={e} act={act} />)}
              </ul>
            )}
            {planned.map((p) => (
              <div key={p.name} className="dia-planned">
                <span>📅 <b>{p.name}</b> is on the plan{p.macros ? ` · ${p.macros.kcal} kcal` : ''}</span>
                <button className="ct-chipbtn" onClick={() => act(() => api.setEaten(date, meal, true), true)}>Ate it</button>
              </div>
            ))}
            <div className="ct-row">
              <button className="ct-chipbtn" onClick={() => setAdding(adding === meal ? null : meal)}>{adding === meal ? 'Close' : '＋ Add food'}</button>
              {!entries.length && <button className="ct-link" onClick={() => act(() => api.copyMeal(addDays(date, -1), date, meal))}>↻ Same as yesterday</button>}
            </div>
            {adding === meal && <AddFood date={date} meal={meal} recipes={recipes} onLogged={() => { setAdding(null); reload(); api.progressChanged(); }} />}
          </div>
        );
      })}

      <div className="ct-card dia-foot">
        <label className="ct-check">
          <input type="checkbox" checked={day.complete} onChange={(e) => act(() => api.setDayComplete(date, e.target.checked))} />
          <span className="ct-box">{day.complete ? '✓' : ''}</span>
          <span>
            <b>{isToday ? 'That’s everything today' : 'That was everything that day'}</b>
            <br /><small className="ct-muted">Complete days teach MA how much you really burn. Leave half-logged days unticked.</small>
          </span>
        </label>
        <Weigh date={date} weight={day.weight} act={act} />
      </div>
      {err && <p className="ct-error">⚠ {err}</p>}
      {!adding && isToday && <button className="dia-fab" onClick={() => setAdding(mealNow())} aria-label="Add food">＋</button>}
    </>
  );
}

// ---------------------------------------------------------------- the daily budget

function Budget({ totals, t }: { totals: Macros; t: DiaryDay['targets'] }) {
  const left = t ? t.kcal - totals.kcal : null;
  return (
    <div className="dia-budget">
      <div className="dia-kcal">
        {t ? (
          <>
            <div className="dia-kcal-sum">
              <span><b>{t.kcal}</b><small>goal</small></span>
              <span>−</span>
              <span><b>{Math.round(totals.kcal)}</b><small>eaten</small></span>
              <span>=</span>
              <span className={left! < 0 ? 'is-over' : 'is-left'}><b>{Math.abs(Math.round(left!))}</b><small>{left! < 0 ? 'over' : 'left'}</small></span>
            </div>
            <Bar value={totals.kcal} goal={t.kcal} kind="kcal" />
          </>
        ) : <div className="dia-kcal-sum"><span><b>{Math.round(totals.kcal)}</b><small>kcal eaten</small></span></div>}
      </div>
      <div className="dia-macros">
        <MacroBar label="Protein" value={totals.protein} goal={t?.protein} kind="p" atLeast />
        <MacroBar label="Fibre" value={totals.fibre} goal={t?.fibre} kind="f" atLeast />
        <MacroBar label="Carbs" value={totals.carbs} goal={t?.carbs} kind="c" />
        <MacroBar label="Fat" value={totals.fat} goal={t?.fat} kind="fat" />
      </div>
    </div>
  );
}

function Bar({ value, goal, kind }: { value: number; goal: number; kind: string }) {
  const pct = goal > 0 ? Math.min(100, (value / goal) * 100) : 0;
  return <div className={`dia-bar is-${kind} ${value > goal * 1.05 ? 'is-over' : ''}`}><span style={{ width: `${pct}%` }} /></div>;
}

/** Protein and fibre are floors to reach; carbs and fat are roughly where to land. */
function MacroBar({ label, value, goal, kind, atLeast }: { label: string; value: number; goal?: number; kind: string; atLeast?: boolean }) {
  const hit = goal ? value >= goal * (atLeast ? 1 : 0.9) : false;
  return (
    <div className="dia-macro">
      <div className="dia-macro-label">
        <b>{label}</b>
        <small>{Math.round(value)}{goal ? ` / ${goal}` : ''} g{hit && atLeast ? ' ✓' : ''}</small>
      </div>
      {goal ? <Bar value={value} goal={goal} kind={kind} /> : <div className="dia-bar" />}
    </div>
  );
}

// ---------------------------------------------------------------- an entry

function EntryRow({ e, act }: { e: LogEntry; act: (fn: () => Promise<unknown>, kitchenToo?: boolean) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const bySrv = e.servings !== null;
  const [amount, setAmount] = useState(String(bySrv ? e.servings : e.grams ?? ''));
  const [macros, setMacros] = useState<Record<keyof Macros, string>>(() => Object.fromEntries(KEYS.map((k) => [k, String(e.macros[k])])) as Record<keyof Macros, string>);
  const save = (p: Parameters<typeof api.updateLog>[1]) => act(async () => { await api.updateLog(e.id, p); setOpen(false); });
  return (
    <li>
      <button className="dia-entry" onClick={() => setOpen(!open)}>
        <span className="dia-entry-name">{e.fromPlan ? '📅 ' : ''}{e.name}<small>{e.amount}</small></span>
        <span className="dia-entry-num"><b>{Math.round(e.macros.kcal)}</b><small>{Math.round(e.macros.protein)}g P</small></span>
      </button>
      {open && (
        <div className="dia-edit">
          {e.kind === 'quick' ? (
            <div className="kit-macroform">
              {KEYS.map((k) => <label key={k} className="kit-field">{k === 'kcal' ? 'kcal' : `${k[0].toUpperCase()}${k.slice(1)} g`}<input className="ct-input gym-num" inputMode="decimal" value={macros[k]} onChange={(x) => setMacros({ ...macros, [k]: x.target.value })} /></label>)}
              <button className="ct-chipbtn" onClick={() => save({ macros: Object.fromEntries(KEYS.map((k) => [k, Number(macros[k]) || 0])) })}>Save</button>
            </div>
          ) : (
            <form className="ct-row" onSubmit={(x) => { x.preventDefault(); const n = Number(amount); if (n > 0) save(bySrv ? { servings: n } : { grams: n }); }}>
              <label className="kit-field">{bySrv ? (e.kind === 'food' ? 'Servings' : 'Portions') : 'Grams'}
                <input className="ct-input gym-num" inputMode="decimal" value={amount} onChange={(x) => setAmount(x.target.value)} />
              </label>
              <button className="ct-chipbtn">Save</button>
            </form>
          )}
          <div className="ct-row">
            <select className="ct-input" value={e.meal} onChange={(x) => save({ meal: x.target.value as MealSlot })} aria-label="Move to meal">
              {MEAL_SLOTS.map((m) => <option key={m} value={m}>{MEAL_NAMES[m]}</option>)}
            </select>
            <button className="ct-link gym-danger" onClick={() => act(() => api.deleteLog(e.id), true)}>Remove</button>
          </div>
          <small className="ct-muted">{Math.round(e.macros.carbs)}g carbs · {Math.round(e.macros.fat)}g fat · {Math.round(e.macros.fibre)}g fibre</small>
        </div>
      )}
    </li>
  );
}

// ---------------------------------------------------------------- adding food

type AddTab = 'recent' | 'search' | 'scan' | 'quick';

function AddFood({ date, meal, recipes, onLogged }: { date: string; meal: MealSlot; recipes: Recipe[]; onLogged: () => void }) {
  const [tab, setTab] = useState<AddTab>('recent');
  const [hit, setHit] = useState<FoodHit | null>(null);
  if (hit) return <Amount hit={hit} date={date} meal={meal} onBack={() => setHit(null)} onLogged={onLogged} />;
  return (
    <div className="dia-add">
      <div className="dia-addtabs">
        {([['recent', '🕘 Recent'], ['search', '🔎 Search'], ['scan', '📷 Scan'], ['quick', '⚡ Quick']] as Array<[AddTab, string]>).map(([id, l]) => (
          <button key={id} className={tab === id ? 'is-on' : ''} onClick={() => setTab(id)}>{l}</button>
        ))}
      </div>
      {tab === 'recent' && <Recent meal={meal} recipes={recipes} onPick={setHit} />}
      {tab === 'search' && <Search onPick={setHit} />}
      {tab === 'scan' && <Scan onPick={setHit} />}
      {tab === 'quick' && <Quick date={date} meal={meal} onLogged={onLogged} />}
    </div>
  );
}

function HitList({ hits, onPick }: { hits: FoodHit[]; onPick: (h: FoodHit) => void }) {
  return (
    <ul className="dia-hits">
      {hits.map((h, i) => {
        const m = h.serving?.macros ?? h.per100;
        const per = h.serving ? h.serving.label : '100 g';
        return (
          <li key={`${h.kind}${h.recipeId ?? h.foodKey ?? h.code}${i}`}>
            <button className="dia-hit" onClick={() => onPick(h)}>
              <span className="dia-entry-name">{h.kind === 'recipe' ? '📖 ' : ''}{h.name}<small>{h.brand ? `${h.brand} · ` : ''}{m ? `${Math.round(m.kcal)} kcal · ${Math.round(m.protein)}g P per ${per}` : 'no values yet'}</small></span>
              <span className="dia-hit-add">＋</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

const recipeHit = (r: Recipe): FoodHit => ({ kind: 'recipe', name: r.name, brand: '', recipeId: r.id, foodKey: null, code: null, per100: null, serving: { label: '1 portion', grams: null, macros: r.macros }, last: null });

function Recent({ meal, recipes, onPick }: { meal: MealSlot; recipes: Recipe[]; onPick: (h: FoodHit) => void }) {
  const [hits, setHits] = useState<FoodHit[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { api.recentFoods(meal).then(setHits, (e) => setErr(errMsg(e))); }, [meal]);
  const mine = recipes.filter((r) => !hits?.some((h) => h.recipeId === r.id)).filter((r) => r.meal === meal || r.meal === 'any' || (r.meal === 'both' && (meal === 'lunch' || meal === 'dinner')));
  if (err) return <p className="ct-error">⚠ {err}</p>;
  if (!hits) return <p className="ct-muted"><small>Loading…</small></p>;
  return (
    <>
      {hits.length > 0 ? <HitList hits={hits} onPick={onPick} /> : <p className="ct-muted"><small>Nothing logged for {MEAL_NAMES[meal].toLowerCase()} yet. Search, scan a barcode or pick a recipe, and it’ll show up here next time.</small></p>}
      {mine.length > 0 && (
        <>
          <p className="ct-muted dia-sub"><small>Your recipes</small></p>
          <HitList hits={mine.map(recipeHit)} onPick={onPick} />
        </>
      )}
    </>
  );
}

function Search({ onPick }: { onPick: (h: FoodHit) => void }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<FoodHit[] | null>(null);
  const [online, setOnline] = useState<FoodHit[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    setOnline(null);
    if (q.trim().length < 2) { setHits(null); return; }
    const t = setTimeout(() => { api.searchFoods(q.trim()).then(setHits, (e) => setErr(errMsg(e))); }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const goOnline = async () => {
    try {
      setBusy(true);
      setErr(null);
      setOnline(await api.searchFoodsOnline(q.trim()));
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <input className="ct-input gym-wide" autoFocus placeholder="Search: skyr, tofu, Fage 0%…" value={q} onChange={(e) => setQ(e.target.value)} />
      {hits && (hits.length ? <HitList hits={hits} onPick={onPick} /> : <p className="ct-muted"><small>Nothing in MA yet.</small></p>)}
      {q.trim().length >= 2 && !online && (
        <button className="ct-link" disabled={busy} onClick={goOnline}>{busy ? 'Searching UK products…' : `🌐 Search UK supermarket products for “${q.trim()}”`}</button>
      )}
      {online && (
        <>
          <p className="ct-muted dia-sub"><small>From Open Food Facts (UK)</small></p>
          {online.length ? <HitList hits={online} onPick={onPick} /> : <p className="ct-muted"><small>No products found. Try the brand name, or scan the barcode.</small></p>}
        </>
      )}
      {err && <p className="ct-error">⚠ {err}</p>}
    </>
  );
}

function Scan({ onPick }: { onPick: (h: FoodHit) => void }) {
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const look = async (c: string) => {
    try {
      setErr(null);
      setBusy('Looking it up…');
      onPick(await api.lookupBarcode(c));
    } catch (e) {
      setErr(errMsg(e));
    } finally {
      setBusy(null);
    }
  };
  const fromPhoto = async (f: File | undefined) => {
    if (!f) return;
    try {
      setErr(null);
      setBusy('Reading the barcode…');
      // Loaded only when needed: the barcode reader is the heaviest part of MA.
      const { readBarcode } = await import('./scan');
      const found = await readBarcode(f);
      if (!found) throw new Error('Couldn’t read a barcode in that photo. Try closer, flat on, in good light, or type the numbers');
      setCode(found);
      await look(found);
    } catch (e) {
      setErr(errMsg(e));
      setBusy(null);
    } finally {
      if (file.current) file.current.value = '';
    }
  };
  return (
    <div className="dia-scan">
      <input ref={file} type="file" accept="image/*" capture="environment" hidden onChange={(e) => fromPhoto(e.target.files?.[0])} />
      <button className="ct-btn" disabled={!!busy} onClick={() => file.current?.click()}>📷 Take a photo of the barcode</button>
      <form className="ct-row" onSubmit={(e) => { e.preventDefault(); if (code.trim()) look(code.trim()); }}>
        <input className="ct-input" inputMode="numeric" placeholder="Or type the barcode numbers" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
        <button className="ct-chipbtn" disabled={code.length < 8 || !!busy}>Look up</button>
      </form>
      {busy && <p className="ct-muted"><small>{busy}</small></p>}
      {err && <p className="ct-error">⚠ {err}</p>}
    </div>
  );
}

function Quick({ date, meal, onLogged }: { date: string; meal: MealSlot; onLogged: () => void }) {
  const [name, setName] = useState('');
  const [v, setV] = useState<Record<keyof Macros, string>>({ kcal: '', protein: '', carbs: '', fat: '', fibre: '' });
  const [err, setErr] = useState<string | null>(null);
  const log = async () => {
    try {
      await api.logFood({ date, meal, name: name.trim() || 'Quick add', macros: Object.fromEntries(KEYS.map((k) => [k, Number(v[k]) || 0])) });
      onLogged();
    } catch (e) {
      setErr(errMsg(e));
    }
  };
  return (
    <div className="dia-quick">
      <input className="ct-input gym-wide" placeholder="What was it? e.g. Café oat latte" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="kit-macroform">
        {KEYS.map((k) => <label key={k} className="kit-field">{k === 'kcal' ? 'kcal' : `${k[0].toUpperCase()}${k.slice(1)} g`}<input className="ct-input gym-num" inputMode="decimal" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>)}
      </div>
      <button className="ct-btn" disabled={!Number(v.kcal) && !Number(v.protein)} onClick={log}>Log it</button>
      {err && <p className="ct-error">⚠ {err}</p>}
    </div>
  );
}

/** How much did you have? Shows what it adds up to before you log it. */
function Amount({ hit, date, meal, onBack, onLogged }: { hit: FoodHit; date: string; meal: MealSlot; onBack: () => void; onLogged: () => void }) {
  const canServe = !!hit.serving;
  const canGram = !!hit.per100;
  const [bySrv, setBySrv] = useState(hit.last ? hit.last.servings !== null && canServe : canServe);
  const [n, setN] = useState(() => String(hit.last ? (hit.last.servings !== null && canServe ? hit.last.servings : hit.last.grams ?? 100) : canServe ? 1 : 100));
  const [m, setM] = useState<MealSlot>(meal);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const amount = Number(n) || 0;
  const preview = bySrv ? (hit.serving ? scale(hit.serving.macros, amount) : null) : hit.per100 ? scale(hit.per100, amount / 100) : null;
  const log = async () => {
    try {
      setBusy(true);
      setErr(null);
      const what = hit.recipeId ? { recipeId: hit.recipeId } : hit.foodKey ? { foodKey: hit.foodKey } : { code: hit.code ?? undefined };
      await api.logFood({ date, meal: m, ...what, ...(bySrv ? { servings: amount } : { grams: amount }) });
      onLogged();
    } catch (e) {
      setErr(errMsg(e));
      setBusy(false);
    }
  };
  if (!canServe && !canGram) {
    return (
      <div className="dia-add">
        <button className="ct-link" onClick={onBack}>← Back</button>
        <p className="ct-muted"><b>{hit.name}</b>: Open Food Facts has no nutrition values for this one yet. Use ⚡ Quick and copy them off the packet.</p>
      </div>
    );
  }
  return (
    <div className="dia-add dia-amount">
      <button className="ct-link" onClick={onBack}>← Back</button>
      <strong className="dia-amount-name">{hit.name}</strong>
      {hit.brand && <small className="ct-muted">{hit.brand}</small>}
      <form className="ct-row" onSubmit={(e) => { e.preventDefault(); if (amount > 0) log(); }}>
        <input className="ct-input gym-num" inputMode="decimal" autoFocus value={n} onChange={(e) => setN(e.target.value)} aria-label="How much" />
        {canServe && canGram ? (
          <select className="ct-input" value={bySrv ? 's' : 'g'} onChange={(e) => {
            const s = e.target.value === 's';
            setBySrv(s);
            setN(s ? '1' : String(hit.serving?.grams ?? 100));
          }}>
            <option value="s">× {hit.serving!.label}</option>
            <option value="g">grams</option>
          </select>
        ) : <span className="ct-muted">{bySrv ? `× ${hit.serving!.label}` : 'grams'}</span>}
        <select className="ct-input" value={m} onChange={(e) => setM(e.target.value as MealSlot)} aria-label="Meal">
          {MEAL_SLOTS.map((x) => <option key={x} value={x}>{MEAL_NAMES[x]}</option>)}
        </select>
      </form>
      {preview && (
        <span className="kit-macros">
          <span>{Math.round(preview.kcal)} kcal</span>
          <span className="is-p">{Math.round(preview.protein)}g protein</span>
          <span className="is-f">{Math.round(preview.fibre)}g fibre</span>
          <span>{Math.round(preview.carbs)}g carbs</span>
          <span>{Math.round(preview.fat)}g fat</span>
        </span>
      )}
      <button className="ct-btn" disabled={amount <= 0 || busy} onClick={log}>{busy ? 'Logging…' : `Log to ${MEAL_NAMES[m].toLowerCase()}`}</button>
      {err && <p className="ct-error">⚠ {err}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- weigh-in

function Weigh({ date, weight, act }: { date: string; weight: number | null; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [kg, setKg] = useState('');
  if (weight !== null) return <p className="ct-muted dia-weigh"><small>⚖️ Weighed in at <b>{weight} kg</b> {date === today() ? 'today' : 'that day'}.</small></p>;
  return (
    <form className="ct-row dia-weigh" onSubmit={(e) => { e.preventDefault(); act(async () => { await api.logWeight(date, Number(kg)); setKg(''); }); }}>
      <span>⚖️</span>
      <input className="ct-input gym-num" inputMode="decimal" placeholder="kg" value={kg} onChange={(e) => setKg(e.target.value)} aria-label="Weight in kg" />
      <button className="ct-chipbtn" disabled={!Number(kg)}>Weigh in</button>
      <small className="ct-muted">Morning, after the loo, before food. Daily is best: MA smooths the ups and downs.</small>
    </form>
  );
}
