import { useCallback, useEffect, useState } from 'react';
import { MEAL_NAMES, MEAL_SLOTS } from '@ma/shared';
import type { CookItem, Food, FreezerItem, KitchenState, Macros, MealSlot, PlanSlot, Recipe, RecipeIngredient, RecipeMeal } from '@ma/shared';
import { Today } from './Diary';
import { Goals } from './Goals';
import * as api from './api';

const today = () => new Date().toLocaleDateString('en-CA');
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('en-CA');
};
const dayName = (date: string, style: 'short' | 'long' = 'short') => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { weekday: style });
const dm = (date: string) => new Date(`${date}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const MEAL_LABEL: Record<RecipeMeal, string> = { breakfast: 'Breakfast', lunch: 'Lunch', dinner: 'Dinner', snack: 'Snack', both: 'Lunch or dinner', any: 'Any meal' };
/** Recipes saved for this slot. */
const fitsSlot = (meal: RecipeMeal, slot: MealSlot) => meal === slot || meal === 'any' || (meal === 'both' && (slot === 'lunch' || slot === 'dinner'));

function Chef({ children }: { children: React.ReactNode }) {
  return (
    <div className="speech th-talk">
      <div className="speech-avatar" aria-hidden>👩🏾‍🍳</div>
      <div>
        <div className="speech-name">Chef Anna</div>
        <div className="speech-text">{children}</div>
      </div>
    </div>
  );
}

function useAct(reload: () => Promise<void>) {
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const act = useCallback(async (fn: () => Promise<unknown>) => {
    try {
      setErr(null);
      setBusy(true);
      await fn();
      await reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }, [reload]);
  return { err, act, busy };
}

export function MacroChips({ m, small }: { m: Macros | null; small?: boolean }) {
  if (!m) return null;
  return (
    <span className={`kit-macros ${small ? 'is-small' : ''}`}>
      <span>{m.kcal} kcal</span>
      <span className="is-p">{Math.round(m.protein)}g protein</span>
      <span className="is-f">{Math.round(m.fibre)}g fibre</span>
      {!small && <span>{Math.round(m.carbs)}g carbs</span>}
      {!small && <span>{Math.round(m.fat)}g fat</span>}
    </span>
  );
}

type Tab = 'today' | 'week' | 'recipes' | 'freezer' | 'goals';

export function Restaurant() {
  const [week, setWeek] = useState<string | undefined>(undefined);
  const [state, setState] = useState<KitchenState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('today');
  const [open, setOpen] = useState<number | null>(null);
  const reload = useCallback(async () => {
    try {
      setError(null);
      setState(await api.getKitchen(week));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not reach the MiniAnnapolis server');
    }
  }, [week]);
  useEffect(() => { reload(); }, [reload]);
  // While ingredients are being looked up in the food database, refresh now and then.
  useEffect(() => {
    if (!state?.lookingUp) return;
    const t = setInterval(reload, 5000);
    return () => clearInterval(t);
  }, [state?.lookingUp, reload]);

  if (!state) return error ? <p className="ct-error">⚠ {error}. Is the server running?</p> : <p className="ct-muted">Sharpening the knives…</p>;
  const toCook = state.cook.filter((c) => !c.cookedAt);
  const greeting = !state.recipes.length
    ? 'Paste a recipe link or type one in, and I’ll work out the macros per portion. Then we plan the week.'
    : state.planned < 4
      ? `${state.planned ? `${state.planned} meal${state.planned === 1 ? '' : 's'} planned` : 'Nothing planned yet'} this week. Fill the grid and I’ll turn it into a batch-cooking list and a shopping list.`
      : toCook.length
        ? `Batch day: ${toCook.map((c) => `${c.name} ×${c.needed + c.extra}`).join(', ')}. Tick it off when it’s cooked.`
        : state.freezerPortions < state.settings.freezerLow
          ? `All cooked 🍳 The freezer’s at ${state.freezerPortions} spare portion${state.freezerPortions === 1 ? '' : 's'}, so cook a little extra next time.`
          : `All cooked and ${state.freezerPortions} portions in the freezer 🧊 No takeout needed.`;

  return (
    <div className="ct kit">
      {tab !== 'today' && tab !== 'goals' && <Chef>{greeting}</Chef>}
      <div className="ct-tabs gym-tabs">
        {([['today', '📒 Today'], ['week', '📅 Plan'], ['recipes', '📖 Recipes'], ['freezer', `🧊 ${state.freezerPortions}`], ['goals', '🎯 Goals']] as Array<[Tab, string]>).map(([id, label]) => (
          <button key={id} className={tab === id ? 'is-on' : ''} onClick={() => setTab(id)}>{label}</button>
        ))}
      </div>
      {tab === 'today' && <Today recipes={state.recipes} onGoals={() => setTab('goals')} reloadKitchen={reload} />}
      {tab === 'goals' && <Goals />}
      {tab === 'week' && <Week state={state} setWeek={setWeek} reload={reload} openRecipe={(id) => { setOpen(id); setTab('recipes'); }} />}
      {tab === 'recipes' && <Recipes state={state} reload={reload} open={open} setOpen={setOpen} />}
      {tab === 'freezer' && <Freezer state={state} reload={reload} />}
    </div>
  );
}

// ---------------------------------------------------------------- 📅 the week

function WeekNav({ week, setWeek }: { week: string; setWeek: (w: string | undefined) => void }) {
  const thisWeek = addDays(today(), -((new Date().getDay() + 6) % 7));
  const label = week === thisWeek ? 'This week' : week === addDays(thisWeek, 7) ? 'Next week' : week === addDays(thisWeek, -7) ? 'Last week' : `Week of ${dm(week)}`;
  return (
    <div className="kit-weeknav">
      <button className="ct-chipbtn" onClick={() => setWeek(addDays(week, -7))} aria-label="Previous week">◀</button>
      <strong>{label}</strong>
      <small>{dm(week)} – {dm(addDays(week, 6))}</small>
      <button className="ct-chipbtn" onClick={() => setWeek(addDays(week, 7))} aria-label="Next week">▶</button>
    </div>
  );
}

function Week({ state, setWeek, reload, openRecipe }: { state: KitchenState; setWeek: (w: string | undefined) => void; reload: () => Promise<void>; openRecipe: (id: number) => void }) {
  const [pick, setPick] = useState<{ date: string; slot: MealSlot } | null>(null);
  const { err, act } = useAct(reload);
  const t = today();
  const avg = (() => {
    const filled = state.days.filter((d) => d.totals.kcal > 0);
    if (!filled.length) return null;
    return { protein: Math.round(filled.reduce((n, d) => n + d.totals.protein, 0) / filled.length), fibre: Math.round(filled.reduce((n, d) => n + d.totals.fibre, 0) / filled.length) };
  })();
  return (
    <>
      <div className="ct-card kit-week">
        <WeekNav week={state.week} setWeek={setWeek} />
        <div className="kit-grid">
          <div className="kit-grid-head"><span />{MEAL_SLOTS.map((m) => <span key={m}>{m === 'breakfast' ? 'Bkfst' : m === 'snack' ? 'Snacks' : MEAL_NAMES[m]}</span>)}</div>
          {state.days.map((d) => (
            <div key={d.date} className={`kit-day ${d.date === t ? 'is-today' : ''}`}>
              <div className="kit-dayname"><strong>{dayName(d.date)}</strong>{d.totals.kcal > 0 && <small>{Math.round(d.totals.protein)}g P</small>}</div>
              {MEAL_SLOTS.map((slot) => (
                <SlotCell key={slot} s={d[slot]} onPick={() => setPick(pick?.date === d.date && pick.slot === slot ? null : { date: d.date, slot })} picking={pick?.date === d.date && pick.slot === slot}
                  onEaten={(v) => act(() => api.setEaten(d.date, slot, v))} />
              ))}
            </div>
          ))}
        </div>
        {pick && <Picker state={state} at={pick} onClose={() => setPick(null)} reload={reload} openRecipe={openRecipe} />}
        {avg && <p className="ct-muted kit-avg"><small>Planned meals average <b>{avg.protein}g protein</b> and <b>{avg.fibre}g fibre</b> a day across the meals you’ve planned.</small></p>}
        {state.planned === 0 && (
          <div className="ct-row">
            <button className="ct-link" onClick={() => act(() => api.copyWeek(addDays(state.week, -7), state.week))}>↻ Copy last week’s plan</button>
          </div>
        )}
        {err && <p className="ct-error">⚠ {err}</p>}
      </div>
      <Cook state={state} reload={reload} />
    </>
  );
}

function SlotCell({ s, onPick, picking, onEaten }: { s: PlanSlot; onPick: () => void; picking: boolean; onEaten: (v: boolean) => void }) {
  const filled = !!(s.recipeId || s.freezerId || s.note);
  return (
    <div className={`kit-slot ${filled ? 'is-filled' : ''} ${picking ? 'is-picking' : ''} ${s.eaten ? 'is-eaten' : ''}`}>
      <button className="kit-slot-main" onClick={onPick}>
        {filled ? (
          <>
            <span className="kit-slot-name">{s.name}</span>
            {s.macros && <small>{s.macros.kcal} kcal · {Math.round(s.macros.protein)}g P</small>}
          </>
        ) : <span className="kit-slot-add">＋</span>}
      </button>
      {(s.recipeId || s.freezerId) && (
        <button className={`kit-eat ${s.eaten ? 'is-on' : ''}`} title={s.eaten ? 'Eaten' : s.prepped ? 'Prepped: tap when you eat it' : 'Tap when you eat it'} onClick={() => onEaten(!s.eaten)}>
          {s.eaten ? '✓' : s.prepped ? '🍱' : '·'}
        </button>
      )}
    </div>
  );
}

function Picker({ state, at, onClose, reload, openRecipe }: { state: KitchenState; at: { date: string; slot: MealSlot }; onClose: () => void; reload: () => Promise<void>; openRecipe: (id: number) => void }) {
  const [note, setNote] = useState('');
  const [q, setQ] = useState('');
  const { err, act } = useAct(reload);
  const set = (p: Parameters<typeof api.setSlot>[2]) => act(async () => { await api.setSlot(at.date, at.slot, p); api.progressChanged(); onClose(); });
  const cur = state.days.find((d) => d.date === at.date)?.[at.slot];
  const fits = state.recipes.filter((r) => fitsSlot(r.meal, at.slot)).filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase()));
  const others = state.recipes.filter((r) => !fits.includes(r) && (!q || r.name.toLowerCase().includes(q.toLowerCase())));
  const sorted = [...fits].sort((a, b) => b.score - a.score);
  const frozen = state.freezer.filter((f) => f.portions - f.reserved > 0);
  return (
    <div className="kit-picker">
      <div className="kit-picker-head">
        <strong>{dayName(at.date, 'long')} {at.slot}</strong>
        <button className="ct-link" onClick={onClose}>Close</button>
      </div>
      {state.recipes.length > 6 && <input className="ct-input gym-wide" placeholder="Search recipes…" value={q} onChange={(e) => setQ(e.target.value)} />}
      {!state.recipes.length && <p className="ct-muted"><small>No recipes yet. Add some on the 📖 Recipes tab.</small></p>}
      <div className="kit-options">
        {sorted.map((r, i) => (
          <button key={r.id} className={`kit-option ${cur?.recipeId === r.id ? 'is-on' : ''}`} onClick={() => set({ recipeId: r.id })}>
            <span className="kit-option-name">{i < 3 && !q && r.score >= 3.5 ? '⭐ ' : ''}{r.name}</span>
            <small>{r.rating !== null ? `${'★'.repeat(Math.round(r.rating))} · ` : ''}{r.macros.kcal} kcal · {Math.round(r.macros.protein)}g P{r.minutes ? ` · ${r.minutes} min` : ''}</small>
          </button>
        ))}
        {frozen.map((f) => (
          <button key={`f${f.id}`} className={`kit-option is-frozen ${cur?.freezerId === f.id ? 'is-on' : ''}`} onClick={() => set({ freezerId: f.id })}>
            <span className="kit-option-name">🧊 {f.name}</span>
            <small>{f.portions - f.reserved} left in the freezer{f.macros ? ` · ${f.macros.kcal} kcal` : ''}</small>
          </button>
        ))}
        {others.length > 0 && <p className="ct-muted kit-others"><small>Saved for other meals:</small></p>}
        {others.map((r) => (
          <button key={r.id} className="kit-option is-other" onClick={() => set({ recipeId: r.id })}>
            <span className="kit-option-name">{r.name}</span>
            <small>{r.macros.kcal} kcal · {Math.round(r.macros.protein)}g P</small>
          </button>
        ))}
      </div>
      <form className="ct-row kit-note" onSubmit={(e) => { e.preventDefault(); if (note.trim()) set({ note }); }}>
        <input className="ct-input" placeholder="Or a note: out with friends, leftovers…" value={note} onChange={(e) => setNote(e.target.value)} />
        <button className="ct-chipbtn" disabled={!note.trim()}>Add</button>
      </form>
      <div className="ct-row">
        {cur?.recipeId && <button className="ct-link" onClick={() => openRecipe(cur.recipeId!)}>📖 Open recipe</button>}
        {(cur?.recipeId || cur?.freezerId || cur?.note) && <button className="ct-link gym-danger" onClick={() => set({ clear: true })}>Clear</button>}
      </div>
      {err && <p className="ct-error">⚠ {err}</p>}
    </div>
  );
}

function Cook({ state, reload }: { state: KitchenState; reload: () => Promise<void> }) {
  const { err, act } = useAct(reload);
  if (!state.cook.length) return null;
  return (
    <div className="ct-card">
      <div className="ct-card-title">🍳 Batch cooking</div>
      <p className="ct-muted"><small>Everything this week’s plan needs, cooked in one go. Add extra portions and they go in the freezer.</small></p>
      <ul className="kit-cook">
        {state.cook.map((c) => <CookRow key={c.recipeId} c={c} week={state.week} act={act} />)}
      </ul>
      {err && <p className="ct-error">⚠ {err}</p>}
    </div>
  );
}

function CookRow({ c, week, act }: { c: CookItem; week: string; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  const total = c.needed + c.extra;
  const batches = total / c.servings;
  // Cooking part of a recipe is fiddly: round up to whole batches and freeze the rest.
  const full = Math.ceil(total / c.servings - 0.01) * c.servings;
  const days = c.days.map((d) => dayName(d)).join(', ');
  return (
    <li className={c.cookedAt ? 'is-done' : ''}>
      <div className="kit-cook-body">
        <strong>{c.name}</strong>
        <small>
          {c.cookedAt
            ? `Cooked: ${c.madePortions} portion${c.madePortions === 1 ? '' : 's'}${(c.madePortions ?? 0) > c.needed ? ` (${(c.madePortions ?? 0) - c.needed} frozen)` : ''}`
            : `${c.needed} for ${days}${c.extra ? ` + ${c.extra} to freeze` : ''} · recipe makes ${c.servings}${Math.abs(batches - 1) > 0.01 ? `, so ×${Math.round(batches * 100) / 100}` : ''}${c.minutes ? ` · ${c.minutes} min` : ''}`}
        </small>
      </div>
      {!c.cookedAt ? (
        <>
          <span className="kit-stepper" title="Extra portions for the freezer">
            <button onClick={() => act(() => api.setCookExtra(week, c.recipeId, Math.max(0, c.extra - 1)))} disabled={!c.extra}>−</button>
            <span>🧊{c.extra}</span>
            <button onClick={() => act(() => api.setCookExtra(week, c.recipeId, c.extra + 1))}>＋</button>
          </span>
          <button className="ct-btn" onClick={() => act(async () => { await api.markCooked(week, c.recipeId); api.progressChanged(); })}>Cooked</button>
          {full > total && <button className="ct-link kit-full" onClick={() => act(() => api.setCookExtra(week, c.recipeId, full - c.needed))}>Make the full batch (+{full - total} 🧊)</button>}
        </>
      ) : <button className="ct-link" onClick={() => act(() => api.undoCooked(week, c.recipeId))}>Undo</button>}
    </li>
  );
}

// ---------------------------------------------------------------- 📖 recipes

function Recipes({ state, reload, open, setOpen }: { state: KitchenState; reload: () => Promise<void>; open: number | null; setOpen: (id: number | null) => void }) {
  const [adding, setAdding] = useState(false);
  const [link, setLink] = useState('');
  const { err, act, busy } = useAct(reload);
  const r = open ? state.recipes.find((x) => x.id === open) : null;
  if (r) return <RecipeDetail r={r} reload={reload} onClose={() => setOpen(null)} />;
  const sorted = [...state.recipes].sort((a, b) => b.score - a.score);
  return (
    <>
      <div className="ct-card">
        <div className="ct-card-title">＋ Add a recipe</div>
        <form className="ct-row" onSubmit={(e) => {
          e.preventDefault();
          act(async () => { const n = await api.importRecipe(link.trim()); setLink(''); api.progressChanged(); setOpen(n.id); });
        }}>
          <input className="ct-input kit-link" placeholder="Paste a recipe link (BBC Good Food, a blog…)" value={link} onChange={(e) => setLink(e.target.value)} />
          <button className="ct-btn" disabled={!link.trim() || busy}>{busy ? 'Reading…' : 'Import'}</button>
        </form>
        <button className="ct-link" onClick={() => setAdding(!adding)}>{adding ? 'Cancel' : '✎ Type one in instead'}</button>
        {adding && <RecipeEditor r={null} reload={reload} onDone={(id) => { setAdding(false); if (id) setOpen(id); }} />}
        {err && <p className="ct-error">⚠ {err}</p>}
        {state.lookingUp > 0 && <p className="ct-muted"><small>⏳ Looking up {state.lookingUp} ingredient{state.lookingUp === 1 ? '' : 's'} in the food database…</small></p>}
      </div>
      {sorted.length > 0 && (
        <ul className="kit-recipes">
          {sorted.map((x) => (
            <li key={x.id}>
              <button className="kit-recipe" onClick={() => setOpen(x.id)}>
                {x.image ? <img src={x.image} alt="" loading="lazy" referrerPolicy="no-referrer" /> : <span className="kit-recipe-emoji">🥘</span>}
                <span className="kit-recipe-body">
                  <strong>{x.name}</strong>
                  <small>{x.rating !== null ? <span className="kit-stars">{'★'.repeat(Math.round(x.rating))}{'☆'.repeat(5 - Math.round(x.rating))}</span> : 'Not rated yet'} · {MEAL_LABEL[x.meal]}{x.minutes ? ` · ${x.minutes} min` : ''} · serves {x.servings}</small>
                  <MacroChips m={x.macros} small />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function RecipeEditor({ r, reload, onDone }: { r: Recipe | null; reload: () => Promise<void>; onDone: (id?: number) => void }) {
  const [name, setName] = useState(r?.name ?? '');
  const [servings, setServings] = useState(String(r?.servings ?? 4));
  const [minutes, setMinutes] = useState(r?.minutes ? String(r.minutes) : '');
  const [meal, setMeal] = useState<RecipeMeal>(r?.meal ?? 'both');
  const [ingredients, setIngredients] = useState(r?.ingredients.map((i) => i.line).join('\n') ?? '');
  const [steps, setSteps] = useState(r?.steps.join('\n') ?? '');
  const [notes, setNotes] = useState(r?.notes ?? '');
  const { err, act, busy } = useAct(reload);
  const save = () => act(async () => {
    const body = { name, servings: Number(servings) || 1, minutes: Number(minutes) || null, meal, ingredients, steps, notes };
    const saved = r ? await api.saveRecipe(r.id, body) : await api.createRecipe(body);
    api.progressChanged();
    onDone(saved.id);
  });
  return (
    <div className="gym-quick">
      <input className="ct-input" placeholder="Name, e.g. Lentil and spinach dal" value={name} onChange={(e) => setName(e.target.value)} />
      <div className="ct-row">
        <label className="kit-field">Serves <input className="ct-input gym-num" inputMode="numeric" value={servings} onChange={(e) => setServings(e.target.value)} /></label>
        <label className="kit-field">Minutes <input className="ct-input gym-num" inputMode="numeric" value={minutes} onChange={(e) => setMinutes(e.target.value)} /></label>
        <select className="ct-input" value={meal} onChange={(e) => setMeal(e.target.value as RecipeMeal)}>
          {(Object.keys(MEAL_LABEL) as RecipeMeal[]).map((m) => <option key={m} value={m}>{MEAL_LABEL[m]}</option>)}
        </select>
      </div>
      <textarea className="ct-input kit-text" rows={7} placeholder={'Ingredients, one per line:\n200g red lentils\n1 onion, chopped\n2 garlic cloves\n400g tin chopped tomatoes'} value={ingredients} onChange={(e) => setIngredients(e.target.value)} />
      <textarea className="ct-input kit-text" rows={4} placeholder="Method, one step per line (optional)" value={steps} onChange={(e) => setSteps(e.target.value)} />
      <textarea className="ct-input kit-text" rows={2} placeholder="Notes (optional)" value={notes} onChange={(e) => setNotes(e.target.value)} />
      <div className="ct-row">
        <button className="ct-btn" disabled={!name.trim() || busy} onClick={save}>{r ? 'Save' : 'Add recipe'}</button>
        <button className="ct-link" onClick={() => onDone()}>Cancel</button>
      </div>
      {err && <p className="ct-error">⚠ {err}</p>}
    </div>
  );
}

function Stars({ value, onPick }: { value: number; onPick?: (n: number) => void }) {
  return (
    <span className="kit-stars is-big">
      {[1, 2, 3, 4, 5].map((n) => onPick
        ? <button key={n} type="button" onClick={() => onPick(n)} aria-label={`${n} stars`}>{n <= value ? '★' : '☆'}</button>
        : <span key={n}>{n <= value ? '★' : '☆'}</span>)}
    </span>
  );
}

function RecipeDetail({ r, reload, onClose }: { r: Recipe; reload: () => Promise<void>; onClose: () => void }) {
  const [editing, setEditing] = useState(false);
  const [macroEdit, setMacroEdit] = useState(false);
  const [rating, setRating] = useState(0);
  const [note, setNote] = useState('');
  const { err, act } = useAct(reload);
  if (editing) return <div className="ct-card"><div className="ct-card-title">✎ {r.name}</div><RecipeEditor r={r} reload={reload} onDone={() => setEditing(false)} /></div>;
  const from = r.macrosFrom === 'you' ? 'your numbers' : r.macrosFrom === 'site' ? 'the recipe website' : `the ingredients${r.uncounted ? ` (${r.uncounted} not counted yet)` : ''}`;
  return (
    <div className="ct-card kit-detail">
      <button className="ct-link" onClick={onClose}>← All recipes</button>
      {r.image && <img className="kit-hero" src={r.image} alt="" referrerPolicy="no-referrer" />}
      <h3 className="kit-title">{r.name}</h3>
      <p className="ct-muted"><small>{MEAL_LABEL[r.meal]} · serves {r.servings}{r.minutes ? ` · ${r.minutes} min` : ''}{r.timesCooked ? ` · cooked ${r.timesCooked}×` : ''}{r.url && <> · <a href={r.url} target="_blank" rel="noreferrer">original ↗</a></>}</small></p>
      <div className="kit-portion">
        <small>Per portion, from {from}</small>
        <MacroChips m={r.macros} />
        <button className="ct-link" onClick={() => setMacroEdit(!macroEdit)}>{macroEdit ? 'Cancel' : 'Correct these'}</button>
        {r.macrosFrom === 'you' && !macroEdit && <button className="ct-link" onClick={() => act(() => api.saveRecipe(r.id, { macros: null }))}>Use the ingredients again</button>}
        {macroEdit && <MacroForm m={r.macros} onSave={(m) => act(async () => { await api.saveRecipe(r.id, { macros: m }); setMacroEdit(false); })} />}
      </div>

      <div className="ct-card-title kit-sub">Ingredients</div>
      <ul className="kit-ings">
        {r.ingredients.map((i) => <IngredientRow key={i.id} i={i} servings={r.servings} reload={reload} />)}
      </ul>

      {r.steps.length > 0 && (
        <>
          <div className="ct-card-title kit-sub">Method</div>
          <ol className="kit-steps">{r.steps.map((s, n) => <li key={n}>{s}</li>)}</ol>
        </>
      )}
      {r.notes && <p className="kit-notes">{r.notes}</p>}

      <div className="ct-card-title kit-sub">How was it?</div>
      <form className="kit-rate" onSubmit={(e) => { e.preventDefault(); if (rating) act(async () => { await api.rateRecipe(r.id, rating, note); setRating(0); setNote(''); api.progressChanged(); }); }}>
        <Stars value={rating} onPick={setRating} />
        <input className="ct-input" placeholder="What to change next time? (optional)" value={note} onChange={(e) => setNote(e.target.value)} />
        <button className="ct-chipbtn" disabled={!rating}>Rate</button>
      </form>
      {r.ratings.length > 0 && (
        <ul className="kit-ratings">
          {r.ratings.map((x) => (
            <li key={x.id}>
              <Stars value={x.rating} />
              <span>{x.note || <i className="ct-muted">No note</i>}</span>
              <small>{new Date(x.at.replace(' ', 'T')).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}</small>
              <button className="ct-del" aria-label="Delete rating" onClick={() => act(() => api.deleteRating(x.id))}>✕</button>
            </li>
          ))}
        </ul>
      )}
      <p className="ct-muted"><small>Ratings tune Chef Anna’s ⭐ picks: recipes like your favourites rise, and anything you’ve just had rests for a week.</small></p>

      <div className="ct-row">
        <button className="ct-chipbtn" onClick={() => setEditing(true)}>✎ Edit</button>
        <button className="ct-link gym-danger" onClick={() => { if (confirm(`Delete ${r.name}?`)) act(async () => { await api.deleteRecipe(r.id); onClose(); }); }}>Delete</button>
      </div>
      {err && <p className="ct-error">⚠ {err}</p>}
    </div>
  );
}

function IngredientRow({ i, servings, reload }: { i: RecipeIngredient; servings: number; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [grams, setGrams] = useState(i.grams === null ? '' : String(i.grams));
  const [name, setName] = useState(i.name);
  const { err, act } = useAct(reload);
  const status = i.pending ? '⏳ looking up' : !i.food ? (i.aisle === 'spices' ? '' : '⚠ not found') : i.grams === null ? (i.aisle === 'spices' ? '' : '⚠ no amount') : '';
  const kcal = i.food && i.grams !== null ? Math.round((i.food.kcal * i.grams) / 100 / servings) : null;
  return (
    <li className={status.startsWith('⚠') ? 'is-warn' : ''}>
      <button className="kit-ing" onClick={() => setOpen(!open)}>
        <span className="kit-ing-line">{i.line}</span>
        <small>
          {i.grams !== null ? `${i.gramsGuessed ? '≈' : ''}${i.grams} g` : ''}{i.food ? ` · ${i.food.label}` : ''}{kcal !== null ? ` · ${kcal} kcal/portion` : ''} {status}
        </small>
      </button>
      {open && (
        <div className="kit-ing-edit">
          <div className="ct-row">
            <label className="kit-field">Grams in the whole recipe <input className="ct-input gym-num" inputMode="decimal" value={grams} onChange={(e) => setGrams(e.target.value)} /></label>
            <button className="ct-chipbtn" onClick={() => act(() => api.updateIngredient(i.id, { grams: grams === '' ? null : Number(grams) }))}>Save</button>
          </div>
          <div className="ct-row">
            <label className="kit-field">It’s… <input className="ct-input" value={name} onChange={(e) => setName(e.target.value)} /></label>
            <button className="ct-chipbtn" disabled={name.trim() === i.name} onClick={() => act(() => api.updateIngredient(i.id, { name }))}>Look up</button>
          </div>
          {i.food && <FoodForm f={i.food} reload={reload} />}
          {!i.food && !i.pending && i.aisle !== 'spices' && <p className="ct-muted"><small>Try a simpler name above (e.g. “smoked tofu” rather than a brand).</small></p>}
          {err && <p className="ct-error">⚠ {err}</p>}
        </div>
      )}
    </li>
  );
}

const MACRO_KEYS: Array<[keyof Macros, string]> = [['kcal', 'kcal'], ['protein', 'Protein g'], ['carbs', 'Carbs g'], ['fat', 'Fat g'], ['fibre', 'Fibre g']];

function MacroForm({ m, onSave }: { m: Macros; onSave: (m: Macros) => void }) {
  const [v, setV] = useState<Record<keyof Macros, string>>(() => Object.fromEntries(MACRO_KEYS.map(([k]) => [k, String(m[k])])) as Record<keyof Macros, string>);
  return (
    <div className="kit-macroform">
      {MACRO_KEYS.map(([k, l]) => (
        <label key={k} className="kit-field">{l}<input className="ct-input gym-num" inputMode="decimal" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /></label>
      ))}
      <button className="ct-chipbtn" onClick={() => onSave(Object.fromEntries(MACRO_KEYS.map(([k]) => [k, Number(v[k]) || 0])) as unknown as Macros)}>Save</button>
    </div>
  );
}

function FoodForm({ f, reload }: { f: Food; reload: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const { err, act } = useAct(reload);
  const src = f.source === 'builtin' ? 'MA’s food list' : f.source === 'off' ? 'Open Food Facts' : 'you';
  return (
    <div className="kit-food">
      <small>{f.label} per 100 g ({src}): {f.kcal} kcal · {f.protein}g protein · {f.carbs}g carbs · {f.fat}g fat · {f.fibre}g fibre{f.unitG ? ` · one ≈ ${f.unitG} g` : ''}</small>
      <button className="ct-link" onClick={() => setOpen(!open)}>{open ? 'Cancel' : 'Correct (for every recipe)'}</button>
      {open && <MacroForm m={f} onSave={(m) => act(async () => { await api.saveFood({ key: f.key, ...m }); setOpen(false); })} />}
      {err && <p className="ct-error">⚠ {err}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- 🧊 freezer

function Freezer({ state, reload }: { state: KitchenState; reload: () => Promise<void> }) {
  const [name, setName] = useState('');
  const [portions, setPortions] = useState('2');
  const { err, act } = useAct(reload);
  return (
    <>
      <div className="ct-card kit-freezer-top">
        <div className="gym-big"><small>Spare portions</small><strong>{state.freezerPortions}</strong></div>
        <p className="ct-muted"><small>{state.freezerPortions < state.settings.freezerLow ? `Below ${state.settings.freezerLow}: add a few 🧊 extra portions on your next batch cook.` : 'Enough for the nights you can’t be bothered. No takeout needed.'}</small></p>
      </div>
      <div className="ct-card">
        {state.freezer.length ? (
          <ul className="kit-freezer">
            {state.freezer.map((f) => <FreezerRow key={f.id} f={f} act={act} />)}
          </ul>
        ) : <p className="ct-muted">Empty. Batch cook with 🧊 extra portions, or add something below.</p>}
        <form className="ct-row kit-note" onSubmit={(e) => { e.preventDefault(); act(async () => { await api.addFreezer({ name, portions: Number(portions) || 1 }); setName(''); }); }}>
          <input className="ct-input" placeholder="Add to the freezer, e.g. Dal" value={name} onChange={(e) => setName(e.target.value)} list="kit-recipe-names" />
          <datalist id="kit-recipe-names">{state.recipes.map((r) => <option key={r.id} value={r.name} />)}</datalist>
          <input className="ct-input gym-num" inputMode="numeric" value={portions} onChange={(e) => setPortions(e.target.value)} aria-label="Portions" />
          <button className="ct-chipbtn" disabled={!name.trim()}>Add</button>
        </form>
        {err && <p className="ct-error">⚠ {err}</p>}
      </div>
      <div className="ct-card">
        <label className="kit-field">Nudge me when spare portions drop below
          <input className="ct-input gym-num" inputMode="numeric" defaultValue={state.settings.freezerLow} onBlur={(e) => act(() => api.saveKitchenSettings({ freezerLow: Number(e.target.value) || 0 }))} />
        </label>
      </div>
    </>
  );
}

function FreezerRow({ f, act }: { f: FreezerItem; act: (fn: () => Promise<unknown>) => Promise<void> }) {
  return (
    <li>
      <span className="kit-cook-body">
        <strong>🧊 {f.name}</strong>
        <small>Frozen {dm(f.frozenOn)}{f.reserved ? ` · ${f.reserved} planned` : ''}{f.macros ? ` · ${f.macros.kcal} kcal · ${Math.round(f.macros.protein)}g P` : ''}</small>
      </span>
      <span className="kit-stepper">
        <button onClick={() => act(() => api.updateFreezer(f.id, { portions: Math.max(0, f.portions - 1) }))} disabled={!f.portions}>−</button>
        <span>{f.portions}</span>
        <button onClick={() => act(() => api.updateFreezer(f.id, { portions: f.portions + 1 }))}>＋</button>
      </span>
      <button className="ct-del" aria-label="Remove" onClick={() => act(() => api.deleteFreezer(f.id))}>✕</button>
    </li>
  );
}
