/**
 * 📒 Food diary: log recipes, foods, packets (barcode or search) and quick adds, against daily targets.
 * Ticking a planned meal logs it too (see kitchen.setEaten).
 */
import { MEAL_SLOTS, type DiaryDay, type FoodHit, type LogEntry, type Macros, type MealSlot } from '@ma/shared';
import { dayIntake, isComplete, targetsFor } from './body.ts';
import { db } from './db.ts';
import { BUILTIN, normalise } from './foods.ts';
import { buildRecipes, resolveFood, roundMacros, ZERO, type FoodRow } from './kitchen.ts';
import { brandOf, offSearch, type OffProduct } from './off.ts';
import { localDate } from './plans.ts';

const all = <T>(sql: string, ...p: Array<string | number | null>) => db.prepare(sql).all(...p) as T[];
const one = <T>(sql: string, ...p: Array<string | number | null>) => db.prepare(sql).get(...p) as T | undefined;
const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const KEYS: Array<keyof Macros> = ['kcal', 'protein', 'carbs', 'fat', 'fibre'];
const scale = (m: Macros, f: number): Macros => roundMacros(Object.fromEntries(KEYS.map((k) => [k, m[k] * f])) as unknown as Macros);
const isMeal = (s: unknown): s is MealSlot => MEAL_SLOTS.includes(s as MealSlot);

interface LogRow { id: number; date: string; meal: MealSlot; name: string; kind: LogEntry['kind']; recipe_id: number | null; food_key: string | null; grams: number | null; servings: number | null; serving_g: number | null; kcal: number; protein: number; carbs: number; fat: number; fibre: number; plan_slot: string | null; created_at: string }

const fmt = (n: number) => `${Math.round(n * 100) / 100}`;
function amountOf(r: Pick<LogRow, 'kind' | 'grams' | 'servings' | 'serving_g'>) {
  if (r.kind === 'recipe' || r.kind === 'plan') return `${fmt(r.servings ?? 1)} portion${(r.servings ?? 1) === 1 ? '' : 's'}`;
  if (r.servings !== null) return `${fmt(r.servings)} serving${r.servings === 1 ? '' : 's'}${r.serving_g ? ` (${Math.round(r.servings * r.serving_g)} g)` : ''}`;
  if (r.grams !== null) return `${Math.round(r.grams)} g`;
  return '';
}

const toEntry = (r: LogRow): LogEntry => ({
  id: r.id, date: r.date, meal: r.meal, name: r.name, amount: amountOf(r), grams: r.grams, servings: r.servings,
  macros: roundMacros({ kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat, fibre: r.fibre }),
  kind: r.kind, recipeId: r.recipe_id, foodKey: r.food_key, fromPlan: !!r.plan_slot,
});

// ---------------------------------------------------------------- the day

export function diaryDay(date = localDate()): DiaryDay {
  if (!isDate(date)) throw new Error('Pick a date');
  const entries = all<LogRow>('SELECT * FROM food_log WHERE date = ? ORDER BY created_at, id', date).map(toEntry);
  const t = dayIntake(date);
  const recipes = new Map(buildRecipes().map((r) => [r.id, r]));
  const planned = all<{ slot: MealSlot; recipe_id: number | null; freezer_id: number | null; note: string }>(
    'SELECT slot, recipe_id, freezer_id, note FROM plan_slot WHERE date = ? AND eaten_at IS NULL AND (recipe_id IS NOT NULL OR freezer_id IS NOT NULL)', date)
    .map((s) => {
      const f = s.freezer_id ? one<{ name: string; recipe_id: number | null }>('SELECT name, recipe_id FROM freezer WHERE id = ?', s.freezer_id) : undefined;
      const r = recipes.get(s.recipe_id ?? f?.recipe_id ?? -1);
      return { slot: s.slot, name: r?.name ?? (f ? `🧊 ${f.name}` : s.note), macros: r?.macros ?? null };
    });
  return {
    date, entries, totals: roundMacros(t), targets: targetsFor(date), complete: isComplete(date) === 1, planned,
    weight: one<{ kg: number }>('SELECT kg FROM weight_log WHERE date = ?', date)?.kg ?? null,
  };
}

// ---------------------------------------------------------------- foods: what one of something is

interface Unit { name: string; per100: Macros | null; servingG: number | null; servingLabel: string | null; foodKey: string }

function foodUnit(key: string): Unit | null {
  const r = resolveFood(key, new Map());
  if (!r.food) return null;
  const row = one<FoodRow>('SELECT * FROM food WHERE key = ?', key);
  const isPacket = key.startsWith('bc:');
  return {
    name: r.food.label, per100: { kcal: r.food.kcal, protein: r.food.protein, carbs: r.food.carbs, fat: r.food.fat, fibre: r.food.fibre },
    servingG: r.food.unitG, servingLabel: r.food.unitG ? (isPacket ? `1 serving (${Math.round(r.food.unitG)} g)` : `1 (≈${Math.round(r.food.unitG)} g)`) : null,
    foodKey: row?.key ?? key,
  };
}

export interface AddInput { date?: unknown; meal?: unknown; recipeId?: unknown; foodKey?: unknown; code?: unknown; grams?: unknown; servings?: unknown; name?: unknown; macros?: unknown }

export async function addEntry(p: AddInput): Promise<DiaryDay> {
  const date = isDate(p.date) ? p.date : localDate();
  const meal = isMeal(p.meal) ? p.meal : 'snack';
  const grams = Number(p.grams) > 0 ? Math.min(5000, Number(p.grams)) : null;
  const servings = Number(p.servings) > 0 ? Math.min(50, Number(p.servings)) : null;
  const ins = db.prepare(`INSERT INTO food_log (date, meal, name, kind, recipe_id, food_key, grams, servings, serving_g, kcal, protein, carbs, fat, fibre)
    VALUES (@date, @meal, @name, @kind, @recipe_id, @food_key, @grams, @servings, @serving_g, @kcal, @protein, @carbs, @fat, @fibre)`);
  if (p.recipeId) {
    const r = buildRecipes().find((x) => x.id === Number(p.recipeId));
    if (!r) throw new Error('That recipe is gone');
    const n = servings ?? 1;
    ins.run({ date, meal, name: r.name, kind: 'recipe', recipe_id: r.id, food_key: null, grams: null, servings: n, serving_g: null, ...scale(r.macros, n) });
  } else if (p.foodKey || p.code) {
    const key = p.code ? await packetKey(String(p.code)) : String(p.foodKey);
    const u = foodUnit(key);
    if (!u?.per100) throw new Error('MA doesn’t know that food’s values yet');
    let g = grams;
    if (servings && u.servingG) g = servings * u.servingG;
    if (!g) throw new Error('How much? Add grams or servings');
    ins.run({ date, meal, name: u.name, kind: 'food', recipe_id: null, food_key: u.foodKey, grams: g, servings: servings && u.servingG ? servings : null, serving_g: servings && u.servingG ? u.servingG : null, ...scale(u.per100, g / 100) });
  } else {
    const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 120) : 'Quick add';
    const m = (p.macros ?? {}) as Record<string, unknown>;
    const macros = Object.fromEntries(KEYS.map((k) => [k, Math.max(0, Math.min(k === 'kcal' ? 10000 : 1000, Number(m[k]) || 0))])) as unknown as Macros;
    if (!macros.kcal && !macros.protein) throw new Error('Add at least the calories');
    ins.run({ date, meal, name, kind: 'quick', recipe_id: null, food_key: null, grams: null, servings: null, serving_g: null, ...roundMacros(macros) });
  }
  return diaryDay(date);
}

/** Change how much, which meal, or (quick adds) the numbers. */
export function updateEntry(id: number, p: { grams?: unknown; servings?: unknown; meal?: unknown; macros?: unknown; name?: unknown }) {
  const r = one<LogRow>('SELECT * FROM food_log WHERE id = ?', id);
  if (!r) throw new Error('That entry is gone');
  const old: Macros = { kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat, fibre: r.fibre };
  let next = old, grams = r.grams, servings = r.servings;
  if (Number(p.servings) > 0 && (r.kind === 'recipe' || r.kind === 'plan' || r.serving_g)) {
    const n = Math.min(50, Number(p.servings));
    next = scale(old, n / (r.servings ?? 1));
    servings = n;
    if (r.serving_g) grams = n * r.serving_g;
  } else if (Number(p.grams) > 0 && r.grams) {
    const g = Math.min(5000, Number(p.grams));
    next = scale(old, g / r.grams);
    grams = g;
    servings = null;
  } else if (r.kind === 'quick' && p.macros && typeof p.macros === 'object') {
    const m = p.macros as Record<string, unknown>;
    next = roundMacros(Object.fromEntries(KEYS.map((k) => [k, Math.max(0, Number(m[k] ?? old[k]) || 0)])) as unknown as Macros);
  }
  const meal = isMeal(p.meal) ? p.meal : r.meal;
  const name = r.kind === 'quick' && typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 120) : r.name;
  db.prepare('UPDATE food_log SET meal = ?, name = ?, grams = ?, servings = ?, kcal = ?, protein = ?, carbs = ?, fat = ?, fibre = ? WHERE id = ?')
    .run(meal, name, grams, servings, next.kcal, next.protein, next.carbs, next.fat, next.fibre, id);
  return diaryDay(r.date);
}

export function deleteEntry(id: number) {
  const r = one<LogRow>('SELECT * FROM food_log WHERE id = ?', id);
  if (!r) return;
  if (r.plan_slot) {
    // Untick the planned meal too (and put a freezer portion back).
    const [date, slot] = r.plan_slot.split('|');
    const s = one<{ freezer_id: number | null; eaten_at: string | null }>('SELECT freezer_id, eaten_at FROM plan_slot WHERE date = ? AND slot = ?', date, slot);
    if (s?.eaten_at && s.freezer_id) db.prepare('UPDATE freezer SET portions = portions + 1 WHERE id = ?').run(s.freezer_id);
    db.prepare('UPDATE plan_slot SET eaten_at = NULL WHERE date = ? AND slot = ?').run(date, slot);
  }
  db.prepare('DELETE FROM food_log WHERE id = ?').run(id);
}

/** Same breakfast as yesterday: copy one meal (or the whole day) from another date. */
export function copyMeal(from: string, to: string, meal?: unknown) {
  if (!isDate(from) || !isDate(to)) throw new Error('Pick dates');
  const rows = all<LogRow>(`SELECT * FROM food_log WHERE date = ? ${isMeal(meal) ? 'AND meal = ?' : ''} ORDER BY id`, ...(isMeal(meal) ? [from, meal] : [from]));
  if (!rows.length) throw new Error('Nothing logged there to copy');
  const ins = db.prepare(`INSERT INTO food_log (date, meal, name, kind, recipe_id, food_key, grams, servings, serving_g, kcal, protein, carbs, fat, fibre)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const r of rows) ins.run(to, r.meal, r.name, r.kind === 'plan' ? 'recipe' : r.kind, r.recipe_id, r.food_key, r.grams, r.servings, r.serving_g, r.kcal, r.protein, r.carbs, r.fat, r.fibre);
  return diaryDay(to);
}

// ---------------------------------------------------------------- finding something to log

function recipeHit(r: ReturnType<typeof buildRecipes>[number]): FoodHit {
  return { kind: 'recipe', name: r.name, brand: '', recipeId: r.id, foodKey: null, code: null, per100: null, serving: { label: '1 portion', grams: null, macros: r.macros }, last: null };
}

function foodHit(key: string, kind: FoodHit['kind'] = 'food'): FoodHit | null {
  const u = foodUnit(key);
  if (!u?.per100) return null;
  const [name, brand] = key.startsWith('bc:') ? splitBrand(u.name) : [u.name, ''];
  return {
    kind, name, brand, recipeId: null, foodKey: key, code: key.startsWith('bc:') ? key.slice(3) : null, per100: u.per100,
    serving: u.servingG ? { label: u.servingLabel!, grams: u.servingG, macros: scale(u.per100, u.servingG / 100) } : null, last: null,
  };
}
const splitBrand = (label: string): [string, string] => { const m = label.match(/^(.*) · (.*)$/); return m ? [m[1], m[2]] : [label, '']; };

/** What you've logged lately, most-used first (for this meal first). Your usual breakfasts live here. */
export function recentFoods(meal?: unknown): FoodHit[] {
  const rows = all<{ recipe_id: number | null; food_key: string | null; name: string; kind: string; grams: number | null; servings: number | null; n: number; inMeal: number; last: string }>(
    `SELECT recipe_id, food_key, name, kind, grams, servings, COUNT(*) AS n, SUM(meal = ?) AS inMeal, MAX(created_at) AS last
     FROM food_log WHERE date >= date('now', '-90 days') AND kind <> 'quick' AND (recipe_id IS NOT NULL OR food_key IS NOT NULL)
     GROUP BY COALESCE('r' || recipe_id, food_key) ORDER BY inMeal DESC, n DESC, last DESC LIMIT 20`, isMeal(meal) ? meal : '');
  const recipes = new Map(buildRecipes().map((r) => [r.id, r]));
  const out: FoodHit[] = [];
  for (const r of rows) {
    const last = all<{ grams: number | null; servings: number | null }>('SELECT grams, servings FROM food_log WHERE COALESCE(\'r\' || recipe_id, food_key) = ? ORDER BY id DESC LIMIT 1', r.recipe_id ? `r${r.recipe_id}` : r.food_key!)[0];
    const hit = r.recipe_id ? (recipes.get(r.recipe_id) ? recipeHit(recipes.get(r.recipe_id)!) : null) : foodHit(r.food_key!);
    if (hit) out.push({ ...hit, kind: 'recent', last: last ?? null });
  }
  return out;
}

/** Your recipes, foods you've had, MA's food list and packets already looked up. Instant, nothing leaves the Mac. */
export function searchLocal(q: unknown): FoodHit[] {
  const s = String(q ?? '').trim().toLowerCase();
  if (s.length < 2) return [];
  const n = normalise(s).trim();
  const out: FoodHit[] = [];
  const seen = new Set<string>();
  const push = (h: FoodHit | null) => { if (!h) return; const k = h.recipeId ? `r${h.recipeId}` : h.foodKey!; if (!seen.has(k)) { seen.add(k); out.push(h); } };
  for (const r of buildRecipes()) if (r.name.toLowerCase().includes(s)) push(recipeHit(r));
  for (const f of all<{ key: string }>("SELECT key FROM food WHERE status = 'ok' AND (label LIKE ? OR query LIKE ?) ORDER BY source = 'you' DESC, updated_at DESC LIMIT 15", `%${s}%`, `%${s}%`)) push(foodHit(f.key));
  for (const b of BUILTIN) if (b.label.toLowerCase().includes(s) || b.keywords.some((k) => normalise(k).includes(` ${n}`))) push(foodHit(b.key));
  return out.slice(0, 30);
}

// ---- Open Food Facts: search by name (only when you ask) and look up barcodes.

const UA = 'MiniAnnapolis/0.1 (personal food diary)';
let lastSearch = 0;

const numOf = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN);

/** Save a packet so it's instant next time (and shows in recents). Returns its key, or null if it has no usable values. */
function savePacket(p: OffProduct): string | null {
  const n = p.nutriments ?? {};
  let kcal = numOf(n['energy-kcal_100g']);
  if (!Number.isFinite(kcal) && Number.isFinite(numOf(n.energy_100g))) kcal = numOf(n.energy_100g) / 4.184;
  if (!p.code || !Number.isFinite(kcal) || kcal > 950) return null;
  const z = (v: unknown) => (Number.isFinite(numOf(v)) ? Math.round(numOf(v) * 10) / 10 : 0);
  const name = (p.product_name || p.product_name_en || 'Unnamed product').trim().slice(0, 70);
  const brand = brandOf(p.brands).slice(0, 40);
  const serving = Number.isFinite(numOf(p.serving_quantity)) && numOf(p.serving_quantity) > 0 && numOf(p.serving_quantity) < 2000 ? numOf(p.serving_quantity) : null;
  const key = `bc:${p.code}`;
  db.prepare(`INSERT INTO food (key, label, query, kcal, protein, carbs, fat, fibre, unit_g, aisle, source, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'other', 'off', 'ok')
    ON CONFLICT(key) DO UPDATE SET label = excluded.label, kcal = excluded.kcal, protein = excluded.protein, carbs = excluded.carbs, fat = excluded.fat,
      fibre = excluded.fibre, unit_g = excluded.unit_g, updated_at = datetime('now') WHERE food.source = 'off'`)
    .run(key, brand ? `${name} · ${brand}` : name, name, Math.round(kcal), z(n.proteins_100g), z(n.carbohydrates_100g), z(n.fat_100g), z(n.fiber_100g), serving);
  return key;
}

export async function searchOnline(q: unknown): Promise<FoodHit[]> {
  const s = String(q ?? '').trim().slice(0, 80);
  if (s.length < 3) throw new Error('Type a bit more to search');
  // Open Food Facts allows 10 searches a minute.
  const wait = lastSearch + 6500 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  lastSearch = Date.now();
  const products = await offSearch(s, true, 20);
  return products.map(savePacket).filter((k): k is string => !!k).map((k) => foodHit(k)!).filter(Boolean);
}

/** A barcode → the packet (cached after the first time). */
async function packetKey(code: string): Promise<string> {
  const c = code.replace(/\D/g, '');
  if (c.length < 6 || c.length > 14) throw new Error('That doesn’t look like a barcode');
  if (one("SELECT 1 FROM food WHERE key = ? AND status = 'ok'", `bc:${c}`)) return `bc:${c}`;
  const res = await fetch(`https://world.openfoodfacts.org/api/v2/product/${c}.json?fields=code,product_name,product_name_en,brands,nutriments,serving_quantity,serving_size`, {
    headers: { 'user-agent': UA }, signal: AbortSignal.timeout(20_000),
  }).catch(() => { throw new Error('Couldn’t reach Open Food Facts. Check the internet'); });
  const d = (await res.json().catch(() => ({}))) as { status?: number; product?: OffProduct };
  if (!res.ok || d.status !== 1 || !d.product) throw new Error('That barcode isn’t in Open Food Facts yet. Use Quick add with the numbers on the packet');
  const key = savePacket({ ...d.product, code: c });
  if (!key) throw new Error('Open Food Facts has that packet but not its nutrition. Use Quick add with the numbers on the packet');
  return key;
}

export async function barcode(code: unknown): Promise<FoodHit> {
  const key = await packetKey(String(code ?? ''));
  return foodHit(key)!;
}

export { ZERO };
