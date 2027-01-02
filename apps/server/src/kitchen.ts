/**
 * 🍳 Restaurant + 🛒 Market: recipes (typed or imported from a link), macros per portion from MA's food list
 * and Open Food Facts, a mix-and-match weekly plan, batch cooking with extra portions for the freezer,
 * ratings that tune suggestions, and a shopping list minus what's in the pantry. No Claude anywhere.
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import {
  AISLE_ORDER, MEAL_SLOTS, type Aisle, type CookItem, type Food, type FreezerItem, type KitchenSettings, type KitchenState, type Macros,
  type MarketState, type MealSlot, type PantryItem, type PlanSlot, type Recipe, type RecipeIngredient, type RecipeMeal, type ShoppingItem,
} from '@ma/shared';
import { db } from './db.ts';
import { BUILTIN, guessAisle, matchBuiltin, normalise, type BuiltinFood } from './foods.ts';
import { offSearch } from './off.ts';
import { localDate } from './plans.ts';
import { getDoc, setDoc } from './townhall.ts';

db.exec(`
  CREATE TABLE IF NOT EXISTS recipe (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    name          TEXT NOT NULL,
    url           TEXT NOT NULL DEFAULT '',
    image         TEXT NOT NULL DEFAULT '',
    servings      INTEGER NOT NULL DEFAULT 4,
    minutes       INTEGER,
    meal          TEXT NOT NULL DEFAULT 'both',
    steps         TEXT NOT NULL DEFAULT '[]',
    notes         TEXT NOT NULL DEFAULT '',
    site_macros   TEXT,
    site_servings INTEGER,
    you_macros    TEXT,
    created_at    TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE TABLE IF NOT EXISTS recipe_ingredient (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    recipe_id INTEGER NOT NULL,
    position  INTEGER NOT NULL DEFAULT 0,
    line      TEXT NOT NULL,
    qty       REAL,
    unit      TEXT NOT NULL DEFAULT '',
    name      TEXT NOT NULL,
    each_g    REAL,
    grams_you REAL,
    food_key  TEXT
  );
  CREATE INDEX IF NOT EXISTS recipe_ingredient_recipe ON recipe_ingredient (recipe_id);
  CREATE TABLE IF NOT EXISTS food (
    key        TEXT PRIMARY KEY,
    label      TEXT NOT NULL,
    query      TEXT NOT NULL DEFAULT '',
    kcal       REAL NOT NULL DEFAULT 0,
    protein    REAL NOT NULL DEFAULT 0,
    carbs      REAL NOT NULL DEFAULT 0,
    fat        REAL NOT NULL DEFAULT 0,
    fibre      REAL NOT NULL DEFAULT 0,
    unit_g     REAL,
    aisle      TEXT NOT NULL DEFAULT 'other',
    source     TEXT NOT NULL DEFAULT 'off',
    status     TEXT NOT NULL DEFAULT 'pending',
    attempts   INTEGER NOT NULL DEFAULT 0,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE TABLE IF NOT EXISTS recipe_rating (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    recipe_id INTEGER NOT NULL,
    rating    INTEGER NOT NULL,
    note      TEXT NOT NULL DEFAULT '',
    at        TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE TABLE IF NOT EXISTS plan_slot (
    date       TEXT NOT NULL,
    slot       TEXT NOT NULL,
    recipe_id  INTEGER,
    freezer_id INTEGER,
    note       TEXT NOT NULL DEFAULT '',
    eaten_at   TEXT,
    set_at     TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
    PRIMARY KEY (date, slot)
  );
  CREATE TABLE IF NOT EXISTS cook (
    week       TEXT NOT NULL,
    recipe_id  INTEGER NOT NULL,
    extra      INTEGER NOT NULL DEFAULT 0,
    cooked_at  TEXT,
    made       INTEGER,
    freezer_id INTEGER,
    PRIMARY KEY (week, recipe_id)
  );
  CREATE TABLE IF NOT EXISTS freezer (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    recipe_id  INTEGER,
    name       TEXT NOT NULL,
    portions   INTEGER NOT NULL DEFAULT 0,
    frozen_on  TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE TABLE IF NOT EXISTS pantry (
    key      TEXT PRIMARY KEY,
    name     TEXT NOT NULL,
    aisle    TEXT NOT NULL DEFAULT 'other',
    added_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE TABLE IF NOT EXISTS shop_check (
    week TEXT NOT NULL,
    key  TEXT NOT NULL,
    PRIMARY KEY (week, key)
  );
  CREATE TABLE IF NOT EXISTS food_log (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    date       TEXT NOT NULL,
    meal       TEXT NOT NULL,
    name       TEXT NOT NULL,
    kind       TEXT NOT NULL,
    recipe_id  INTEGER,
    food_key   TEXT,
    grams      REAL,
    servings   REAL,
    serving_g  REAL,
    kcal       REAL NOT NULL DEFAULT 0,
    protein    REAL NOT NULL DEFAULT 0,
    carbs      REAL NOT NULL DEFAULT 0,
    fat        REAL NOT NULL DEFAULT 0,
    fibre      REAL NOT NULL DEFAULT 0,
    plan_slot  TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
  );
  CREATE INDEX IF NOT EXISTS food_log_date ON food_log (date);
  CREATE TABLE IF NOT EXISTS shop_extra (
    id      INTEGER PRIMARY KEY AUTOINCREMENT,
    week    TEXT NOT NULL,
    name    TEXT NOT NULL,
    aisle   TEXT NOT NULL DEFAULT 'other',
    checked INTEGER NOT NULL DEFAULT 0
  );
`);

// "Meal plan for the week" in the Sunday reset now ticks itself once 4+ meals are planned.
if (!getDoc<boolean>('kitchen_seeded', false)) {
  try {
    db.prepare("UPDATE routine_item SET auto = 'meal-plan' WHERE routine = 'weekly' AND auto IS NULL AND title = 'Meal plan for the week'").run();
    setDoc('kitchen_seeded', true);
  } catch { /* routines not set up yet: they'll use the new default */ }
}

const all = <T>(sql: string, ...p: Array<string | number | null>) => db.prepare(sql).all(...p) as T[];
const one = <T>(sql: string, ...p: Array<string | number | null>) => db.prepare(sql).get(...p) as T | undefined;
const ZERO: Macros = { kcal: 0, protein: 0, carbs: 0, fat: 0, fibre: 0 };
const isDate = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T12:00:00`);
  d.setDate(d.getDate() + n);
  return d.toLocaleDateString('en-CA');
};
export const mondayOf = (date: string) => {
  const d = new Date(`${date}T12:00:00`);
  return addDays(date, -((d.getDay() + 6) % 7));
};
const round = (m: Macros): Macros => ({
  kcal: Math.round(m.kcal), protein: Math.round(m.protein * 10) / 10, carbs: Math.round(m.carbs * 10) / 10,
  fat: Math.round(m.fat * 10) / 10, fibre: Math.round(m.fibre * 10) / 10,
});

// ---------------------------------------------------------------- settings

const DEFAULTS: KitchenSettings = { freezerLow: 4 };
export const getSettings = (): KitchenSettings => ({ ...DEFAULTS, ...getDoc<Partial<KitchenSettings>>('kitchen_settings', {}) });
export function saveSettings(p: Partial<KitchenSettings>) {
  const s = { ...getSettings(), ...(p.freezerLow !== undefined ? { freezerLow: Math.max(0, Math.min(30, Math.round(Number(p.freezerLow) || 0))) } : {}) };
  setDoc('kitchen_settings', s);
  return s;
}

// ---------------------------------------------------------------- reading an ingredient line

const FRACTIONS: Record<string, number> = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': 0.125, '⅕': 0.2, '⅙': 1 / 6 };

/** Unit spellings → MA's unit. Longest first. */
const UNITS: Array<[RegExp, string]> = ([
  ['tablespoons?|tbsps?|tbls?|tbs', 'tbsp'], ['teaspoons?|tsps?', 'tsp'], ['kilograms?|kilos?|kgs?', 'kg'], ['grams?|gr|g', 'g'],
  ['millilitres?|milliliters?|mls?', 'ml'], ['litres?|liters?|ltrs?|l', 'l'], ['cups?', 'cup'], ['ounces?|oz', 'oz'], ['pounds?|lbs?', 'lb'],
  ['pinch(?:es)?', 'pinch'], ['handfuls?', 'handful'], ['cloves?', 'clove'], ['tins?|cans?', 'tin'], ['packs?|packets?|pkts?', 'pack'],
  ['bunch(?:es)?', 'bunch'], ['slices?', 'slice'], ['sprigs?', 'sprig'], ['jars?', 'jar'], ['bags?', 'bag'], ['blocks?', 'block'],
  ['balls?', 'ball'], ['knobs?', 'knob'], ['cm\\s*(?:piece|chunk|knob)?s?', 'cm'], ['heads?', 'head'], ['stalks?|sticks?', 'stalk'], ['punnets?', 'punnet'],
] as Array<[string, string]>).map(([re, u]) => [new RegExp(`^(?:${re})(?![a-z])\\.?\\s*(?:of\\s+)?`, 'i'), u]);

const DESCRIPTORS = /\b(large|small|medium|big|fresh|freshly|finely|roughly|thinly|coarsely|chopped|diced|sliced|grated|minced|crushed|peeled|deseeded|drained|rinsed|ripe|free[- ]range|organic|optional|about|approx\.?|heaped|level|good|handful|pinch|to taste|to serve|for serving|plus extra|extra)\b/gi;

export interface ParsedLine { qty: number | null; unit: string; name: string; eachG: number | null }

export function parseLine(raw: string): ParsedLine {
  let s = decode(raw).replace(/^[\s\-•*·–]+/, '').trim();
  for (const [c, v] of Object.entries(FRACTIONS)) s = s.replace(new RegExp(`(\\d)?\\s*${c}`, 'g'), (_, d) => (d ? `${Number(d) + v}` : `${v}`));
  s = s.replace(/^(a|an|one)\s+(?=[a-z])/i, '1 ');
  // "pinch chilli flakes", "handful of rocket": one of them
  if (/^(pinch|handful|knob|dash|drizzle|splash|sprig|bunch)\b/i.test(s)) s = `1 ${s}`;
  let qty: number | null = null, unit = '', eachG: number | null = null;
  // "juice of 1 lemon"
  const juice = s.match(/^(?:the\s+)?(juice|zest)\s+(?:of\s+)?(\d+(?:\.\d+)?|half|½)?\s*(?:a\s+)?(.*)$/i);
  if (juice) return { qty: juice[2] === 'half' ? 0.5 : Number(juice[2] ?? 1), unit: juice[1].toLowerCase(), name: clean(juice[3]), eachG: null };
  const num = s.match(/^(\d+)\s+(\d+)\/(\d+)|^(\d+)\/(\d+)|^(\d+(?:[.,]\d+)?)/);
  if (num) {
    qty = num[1] ? Number(num[1]) + Number(num[2]) / Number(num[3]) : num[4] ? Number(num[4]) / Number(num[5]) : Number(num[6].replace(',', '.'));
    s = s.slice(num[0].length);
    s = s.replace(/^\s*(?:-|–|to)\s*\d+(?:[.,]\d+)?/, ''); // a range: keep the first number
    // "2 x 400g tins…"
    const times = s.match(/^\s*x\s*(\d+(?:[.,]\d+)?)\s*(g|ml|kg|l)\b\s*/i);
    if (times) {
      const v = Number(times[1].replace(',', '.'));
      eachG = /k|^l$/i.test(times[2]) ? v * 1000 : v;
      s = s.slice(times[0].length);
      const u = UNITS.find(([re]) => re.test(s));
      unit = u?.[1] ?? 'tin';
      if (u) s = s.replace(u[0], '');
      return { qty, unit, name: clean(s), eachG };
    }
    s = s.trimStart();
    const u = UNITS.find(([re]) => re.test(s));
    if (u) {
      unit = u[1];
      s = s.replace(u[0], '');
      // "400g tin chopped tomatoes" → 1 tin of 400 g
      const pack = (unit === 'g' || unit === 'ml' || unit === 'kg') && s.match(/^(tins?|cans?|packs?|packets?|jars?|blocks?|bags?|tubs?)\s+(?:of\s+)?/i);
      if (pack) {
        eachG = unit === 'kg' ? qty * 1000 : qty;
        qty = 1;
        unit = /tin|can/i.test(pack[1]) ? 'tin' : /jar/i.test(pack[1]) ? 'jar' : 'pack';
        s = s.slice(pack[0].length);
      }
    }
    s = s.replace(/^x\s+/i, '');
  }
  let name = clean(s);
  // "3 garlic cloves"
  const tail = !unit && name.match(/^(.*?\S)\s+(cloves?|sprigs?|stalks?|sticks?)\b\s*(.*)$/i);
  if (tail) {
    name = `${tail[1]} ${tail[3]}`.trim();
    unit = /clove/i.test(tail[2]) ? 'clove' : /sprig/i.test(tail[2]) ? 'sprig' : 'stalk';
  }
  return { qty, unit, name, eachG };
}

function clean(s: string) {
  return s.replace(/\([^)]*\)/g, ' ').split(/,|;|\bfor the\b/i)[0].replace(/^\s*(of|the)\s+/i, '').replace(/\s+/g, ' ').trim() || s.trim();
}

/** Words that only describe, for searching the food database. */
const searchTerms = (name: string) => name.replace(DESCRIPTORS, ' ').replace(/\s+/g, ' ').trim() || name;

function decode(s: string) {
  return s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;|&rsquo;|&lsquo;/g, "'")
    .replace(/&ndash;/g, '–').replace(/&frac12;/g, '½').replace(/&frac14;/g, '¼').replace(/&frac34;/g, '¾').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/\s+/g, ' ').trim();
}

// ---------------------------------------------------------------- foods

interface FoodRow { key: string; label: string; query: string; kcal: number; protein: number; carbs: number; fat: number; fibre: number; unit_g: number | null; aisle: Aisle; source: Food['source']; status: 'ok' | 'pending' | 'missing'; attempts: number }

const BUILTIN_BY_KEY = new Map(BUILTIN.map((f) => [f.key, f]));
const fromBuiltin = (b: BuiltinFood): Food => ({ key: b.key, label: b.label, source: 'builtin', unitG: b.unitG, kcal: b.kcal, protein: b.protein, carbs: b.carbs, fat: b.fat, fibre: b.fibre });
const fromRow = (r: FoodRow): Food => ({ key: r.key, label: r.label, source: r.source, unitG: r.unit_g, kcal: r.kcal, protein: r.protein, carbs: r.carbs, fat: r.fat, fibre: r.fibre });

/** Which food an ingredient name means: MA's list first, then a database lookup (queued). */
function foodKeyFor(name: string): string {
  const b = matchBuiltin(name);
  if (b) return b.key;
  const q = searchTerms(name);
  const key = `off:${normalise(q).trim()}`;
  if (!one('SELECT 1 FROM food WHERE key = ?', key)) {
    db.prepare("INSERT INTO food (key, label, query, aisle, source, status) VALUES (?, ?, ?, ?, 'off', 'pending')").run(key, q, q, guessAisle(q));
  }
  return key;
}

interface Resolved { food: Food | null; aisle: Aisle; pending: boolean }
function resolve(key: string | null, cache: Map<string, Resolved>): Resolved {
  if (!key) return { food: null, aisle: 'other', pending: false };
  const hit = cache.get(key);
  if (hit) return hit;
  const row = one<FoodRow>('SELECT * FROM food WHERE key = ?', key);
  const b = BUILTIN_BY_KEY.get(key);
  let r: Resolved;
  if (row && row.status === 'ok') r = { food: fromRow(row), aisle: row.aisle, pending: false };
  else if (b) r = { food: fromBuiltin(b), aisle: b.aisle, pending: false };
  else r = { food: null, aisle: row?.aisle ?? 'other', pending: row?.status === 'pending' };
  cache.set(key, r);
  return r;
}

/** Correct a food's values (per 100 g), for every recipe that uses it. */
export function saveFood(p: { key?: unknown; label?: unknown; unitG?: unknown } & Partial<Record<keyof Macros, unknown>>) {
  const key = String(p.key ?? '');
  const cur = resolve(key, new Map());
  if (!key || (!cur.food && !one('SELECT 1 FROM food WHERE key = ?', key))) throw new Error('Unknown food');
  const base = cur.food ?? { ...ZERO, label: String(p.label ?? key), unitG: null };
  const n = (v: unknown, d: number) => (v === undefined || v === '' ? d : Math.max(0, Math.min(1000, Number(v) || 0)));
  db.prepare(`INSERT INTO food (key, label, query, kcal, protein, carbs, fat, fibre, unit_g, aisle, source, status)
    VALUES (@key, @label, @label, @kcal, @protein, @carbs, @fat, @fibre, @unit_g, @aisle, 'you', 'ok')
    ON CONFLICT(key) DO UPDATE SET label = @label, kcal = @kcal, protein = @protein, carbs = @carbs, fat = @fat, fibre = @fibre,
      unit_g = @unit_g, source = 'you', status = 'ok', updated_at = datetime('now')`).run({
    key, label: typeof p.label === 'string' && p.label.trim() ? p.label.trim().slice(0, 80) : base.label,
    kcal: n(p.kcal, base.kcal), protein: n(p.protein, base.protein), carbs: n(p.carbs, base.carbs), fat: n(p.fat, base.fat), fibre: n(p.fibre, base.fibre),
    unit_g: p.unitG === undefined ? base.unitG : p.unitG === null || p.unitG === '' ? null : Math.max(0, Number(p.unitG) || 0),
    aisle: cur.aisle,
  });
}

// ---- Open Food Facts: one search every 7 seconds at most (their limit is 10 a minute), cached for good.

let lookingUp = false;

/** The first product with usable values per 100 g. */
async function offBest(q: string, uk: boolean) {
  const num = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN);
  for (const p of await offSearch(q, uk, 8)) {
    const n = p.nutriments ?? {};
    const kcal = num(n['energy-kcal_100g']), protein = num(n.proteins_100g);
    if (!Number.isFinite(kcal) || !Number.isFinite(protein) || kcal > 950) continue;
    const z = (v: unknown) => (Number.isFinite(num(v)) ? num(v) : 0);
    return { label: (p.product_name || q).slice(0, 80), kcal, protein, carbs: z(n.carbohydrates_100g), fat: z(n.fat_100g), fibre: z(n.fiber_100g) };
  }
  return null;
}

async function lookupNext() {
  if (lookingUp) return;
  const f = one<FoodRow>("SELECT * FROM food WHERE status = 'pending' ORDER BY attempts, updated_at LIMIT 1");
  if (!f) return;
  lookingUp = true;
  db.prepare("UPDATE food SET attempts = attempts + 1, updated_at = datetime('now') WHERE key = ?").run(f.key);
  try {
    const hit = (await offBest(f.query, true)) ?? (await new Promise((r) => setTimeout(r, 7000)), await offBest(f.query, false));
    if (hit) db.prepare("UPDATE food SET label = ?, kcal = ?, protein = ?, carbs = ?, fat = ?, fibre = ?, status = 'ok' WHERE key = ? AND source = 'off'")
      .run(`${hit.label}`, hit.kcal, hit.protein, hit.carbs, hit.fat, hit.fibre, f.key);
    else db.prepare("UPDATE food SET status = 'missing' WHERE key = ? AND source = 'off'").run(f.key);
  } catch (e) {
    console.warn('[kitchen] food lookup failed:', (e as Error).message);
    if (f.attempts + 1 >= 3) db.prepare("UPDATE food SET status = 'missing' WHERE key = ? AND source = 'off'").run(f.key);
  } finally {
    lookingUp = false;
  }
}

/** Try a "not found" food again (e.g. after fixing its name). */
export function retryFood(key: string) {
  db.prepare("UPDATE food SET status = 'pending', attempts = 0 WHERE key = ? AND source = 'off'").run(key);
}

// ---------------------------------------------------------------- grams per ingredient

const UNIT_G: Record<string, number> = { cm: 5, g: 1, kg: 1000, ml: 1, l: 1000, tsp: 5, tbsp: 15, oz: 28.35, lb: 453.6, pinch: 0.5, handful: 30, clove: 5, sprig: 2, knob: 10, juice: 30, zest: 2 };
const GUESS_G: Record<string, number> = { cup: 200, bunch: 50, jar: 300, bag: 200, pack: 200, block: 250, punnet: 250, head: 300, stalk: 40, slice: 30, ball: 125, tin: 400 };

function gramsOf(r: IngRow, food: Food | null): { grams: number | null; guessed: boolean } {
  if (r.grams_you !== null) return { grams: r.grams_you, guessed: false };
  if (r.qty === null) return { grams: null, guessed: false };
  if (UNIT_G[r.unit] !== undefined) return { grams: r.qty * UNIT_G[r.unit], guessed: ['handful', 'pinch', 'juice', 'cm'].includes(r.unit) };
  // Tins: MA knows drained weights (a 400 g tin of chickpeas is ~240 g of chickpeas).
  if (r.unit === 'tin' && food?.unitG) return { grams: r.qty * food.unitG, guessed: !r.each_g };
  if (r.each_g) return { grams: r.qty * r.each_g, guessed: false };
  // A tin, slice, block or ball of something MA knows the size of.
  if (['tin', 'slice', 'block', 'ball', 'pack', 'head'].includes(r.unit) && food?.unitG) return { grams: r.qty * food.unitG, guessed: true };
  if (GUESS_G[r.unit] !== undefined) return { grams: r.qty * GUESS_G[r.unit], guessed: true };
  if (r.unit === '' && food?.unitG) return { grams: r.qty * food.unitG, guessed: true };
  return { grams: null, guessed: false };
}

// ---------------------------------------------------------------- recipes

interface RecipeRow { id: number; name: string; url: string; image: string; servings: number; minutes: number | null; meal: RecipeMeal; steps: string; notes: string; site_macros: string | null; site_servings: number | null; you_macros: string | null; created_at: string }
interface IngRow { id: number; recipe_id: number; position: number; line: string; qty: number | null; unit: string; name: string; each_g: number | null; grams_you: number | null; food_key: string | null }

function ingredientsOf(r: RecipeRow, cache: Map<string, Resolved>) {
  return all<IngRow>('SELECT * FROM recipe_ingredient WHERE recipe_id = ? ORDER BY position, id', r.id).map((i) => {
    const res = resolve(i.food_key, cache);
    const g = gramsOf(i, res.food);
    const ing: RecipeIngredient = {
      id: i.id, line: i.line, qty: i.qty, unit: i.unit, name: i.name, grams: g.grams === null ? null : Math.round(g.grams), gramsGuessed: g.guessed,
      aisle: res.aisle, food: res.food, pending: res.pending,
    };
    return { ing, row: i };
  });
}

function computeMacros(r: RecipeRow, ings: RecipeIngredient[]) {
  const sum = { ...ZERO };
  let uncounted = 0;
  for (const i of ings) {
    if (i.food && i.grams !== null) for (const k of Object.keys(sum) as Array<keyof Macros>) sum[k] += (i.food[k] * i.grams) / 100;
    else if (i.aisle !== 'spices') uncounted++;
  }
  const per = Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, v / Math.max(1, r.servings)])) as unknown as Macros;
  return { per: round(per), uncounted };
}

function lastPlannedMap() {
  return new Map(all<{ recipe_id: number; d: string }>('SELECT recipe_id, MAX(date) AS d FROM plan_slot WHERE recipe_id IS NOT NULL GROUP BY recipe_id').map((x) => [x.recipe_id, x.d]));
}

function buildRecipes(): Recipe[] {
  const cache = new Map<string, Resolved>();
  const ratings = all<{ id: number; recipe_id: number; rating: number; note: string; at: string }>('SELECT * FROM recipe_rating ORDER BY at DESC');
  const cooked = new Map(all<{ recipe_id: number; n: number }>('SELECT recipe_id, COUNT(*) AS n FROM cook WHERE cooked_at IS NOT NULL GROUP BY recipe_id').map((x) => [x.recipe_id, x.n]));
  const last = lastPlannedMap();
  const today = localDate();
  const list = all<RecipeRow>('SELECT * FROM recipe ORDER BY name COLLATE NOCASE').map((r) => {
    const ings = ingredientsOf(r, cache).map((x) => x.ing);
    const mine = ratings.filter((x) => x.recipe_id === r.id);
    const calc = computeMacros(r, ings);
    const you = r.you_macros ? (JSON.parse(r.you_macros) as Macros) : null;
    const site = r.site_macros && r.site_servings === r.servings ? (JSON.parse(r.site_macros) as Macros) : null;
    const recipe: Recipe = {
      id: r.id, name: r.name, url: r.url, image: r.image, servings: r.servings, minutes: r.minutes, meal: r.meal,
      steps: JSON.parse(r.steps) as string[], notes: r.notes, ingredients: ings,
      macros: you ?? site ?? calc.per, macrosFrom: you ? 'you' : site ? 'site' : 'ingredients', uncounted: you || site ? 0 : calc.uncounted,
      rating: mine.length ? Math.round((mine.reduce((n, x) => n + x.rating, 0) / mine.length) * 10) / 10 : null,
      ratings: mine.map((x) => ({ id: x.id, rating: x.rating, note: x.note, at: x.at })),
      lastPlanned: last.get(r.id) ?? null, timesCooked: cooked.get(r.id) ?? 0, score: 0,
    };
    return recipe;
  });
  // Taste: your rating; unrated recipes borrow from rated ones that share ingredients; a nudge for protein and fibre;
  // and a rest for anything you've just had.
  const keys = new Map(list.map((r) => [r.id, new Set(r.ingredients.map((i) => i.food?.key).filter(Boolean) as string[])]));
  const rated = list.filter((r) => r.rating !== null);
  for (const r of list) {
    let s = r.rating ?? 3.2;
    if (r.rating === null && rated.length) {
      const near = rated.filter((o) => [...keys.get(r.id)!].filter((k) => keys.get(o.id)!.has(k)).length >= 2);
      if (near.length) s = (s + near.reduce((n, o) => n + o.rating!, 0) / near.length) / 2;
    }
    if (r.macros.protein >= 25) s += 0.3;
    if (r.macros.fibre >= 8) s += 0.2;
    if (r.lastPlanned) {
      const ago = (new Date(`${today}T12:00:00`).getTime() - new Date(`${r.lastPlanned}T12:00:00`).getTime()) / 864e5;
      if (ago >= 0 && ago < 7) s -= 0.8;
      else if (ago >= 0 && ago < 14) s -= 0.3;
    }
    r.score = Math.round(s * 100) / 100;
  }
  return list;
}

export function getRecipe(id: number) {
  const r = buildRecipes().find((x) => x.id === id);
  if (!r) throw new Error('That recipe is gone');
  return r;
}

const MEALS: RecipeMeal[] = ['breakfast', 'lunch', 'dinner', 'snack', 'both', 'any'];
const lines = (v: unknown): string[] =>
  (Array.isArray(v) ? v.map(String) : typeof v === 'string' ? v.split('\n') : []).map((s) => s.trim()).filter(Boolean);

function writeIngredients(recipeId: number, list: string[]) {
  const before = new Map(all<IngRow>('SELECT * FROM recipe_ingredient WHERE recipe_id = ?', recipeId).map((r) => [r.line, r]));
  db.prepare('DELETE FROM recipe_ingredient WHERE recipe_id = ?').run(recipeId);
  const ins = db.prepare('INSERT INTO recipe_ingredient (recipe_id, position, line, qty, unit, name, each_g, grams_you, food_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
  list.slice(0, 60).forEach((line, i) => {
    const old = before.get(line);
    const p = parseLine(line);
    ins.run(recipeId, i, line.slice(0, 300), p.qty, p.unit, (old?.name ?? p.name).slice(0, 120), p.eachG, old?.grams_you ?? null, old?.food_key ?? foodKeyFor(old?.name ?? p.name));
  });
}

export interface RecipeInput { name?: unknown; servings?: unknown; minutes?: unknown; meal?: unknown; ingredients?: unknown; steps?: unknown; notes?: unknown; url?: unknown; image?: unknown; macros?: unknown }

export function saveRecipe(id: number | null, p: RecipeInput, site?: { macros: Macros | null; servings: number }): Recipe {
  const cur = id ? one<RecipeRow>('SELECT * FROM recipe WHERE id = ?', id) : undefined;
  if (id && !cur) throw new Error('That recipe is gone');
  const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 120) : cur?.name;
  if (!name) throw new Error('Give the recipe a name');
  const servings = p.servings !== undefined ? Math.max(1, Math.min(40, Math.round(Number(p.servings) || 1))) : cur?.servings ?? 4;
  const minutes = p.minutes !== undefined ? (Number(p.minutes) > 0 ? Math.min(1440, Math.round(Number(p.minutes))) : null) : cur?.minutes ?? null;
  const meal = MEALS.includes(p.meal as RecipeMeal) ? (p.meal as RecipeMeal) : cur?.meal ?? 'both';
  const steps = p.steps !== undefined ? JSON.stringify(lines(p.steps).slice(0, 60).map((s) => s.slice(0, 1500))) : cur?.steps ?? '[]';
  const notes = typeof p.notes === 'string' ? p.notes.slice(0, 3000) : cur?.notes ?? '';
  const url = typeof p.url === 'string' ? p.url.trim().slice(0, 600) : cur?.url ?? '';
  const image = typeof p.image === 'string' ? p.image.trim().slice(0, 600) : cur?.image ?? '';
  let you = cur?.you_macros ?? null;
  if (p.macros === null) you = null;
  else if (p.macros && typeof p.macros === 'object') {
    const m = p.macros as Record<string, unknown>;
    you = JSON.stringify(round({ kcal: Number(m.kcal) || 0, protein: Number(m.protein) || 0, carbs: Number(m.carbs) || 0, fat: Number(m.fat) || 0, fibre: Number(m.fibre) || 0 }));
  }
  let rid = id;
  db.exec('BEGIN');
  try {
    if (cur) {
      db.prepare('UPDATE recipe SET name = ?, servings = ?, minutes = ?, meal = ?, steps = ?, notes = ?, url = ?, image = ?, you_macros = ? WHERE id = ?')
        .run(name, servings, minutes, meal, steps, notes, url, image, you, cur.id);
    } else {
      rid = Number(db.prepare('INSERT INTO recipe (name, servings, minutes, meal, steps, notes, url, image, you_macros, site_macros, site_servings) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .run(name, servings, minutes, meal, steps, notes, url, image, you, site?.macros ? JSON.stringify(round(site.macros)) : null, site?.macros ? site.servings : null).lastInsertRowid);
    }
    if (p.ingredients !== undefined) writeIngredients(rid!, lines(p.ingredients));
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return getRecipe(rid!);
}

export function deleteRecipe(id: number) {
  db.prepare('DELETE FROM recipe_ingredient WHERE recipe_id = ?').run(id);
  db.prepare('DELETE FROM recipe_rating WHERE recipe_id = ?').run(id);
  db.prepare('UPDATE plan_slot SET recipe_id = NULL WHERE recipe_id = ?').run(id);
  db.prepare('DELETE FROM cook WHERE recipe_id = ? AND cooked_at IS NULL').run(id);
  db.prepare('UPDATE freezer SET recipe_id = NULL WHERE recipe_id = ?').run(id);
  db.prepare('DELETE FROM recipe WHERE id = ?').run(id);
}

/** Change one ingredient: its grams, or what it is (which looks it up again). */
export function updateIngredient(id: number, p: { grams?: unknown; name?: unknown }) {
  const r = one<IngRow>('SELECT * FROM recipe_ingredient WHERE id = ?', id);
  if (!r) throw new Error('That ingredient is gone');
  if (p.grams !== undefined) {
    const g = p.grams === null || p.grams === '' ? null : Math.max(0, Math.min(20000, Number(p.grams) || 0));
    db.prepare('UPDATE recipe_ingredient SET grams_you = ? WHERE id = ?').run(g, id);
  }
  if (typeof p.name === 'string' && p.name.trim()) {
    const name = p.name.trim().slice(0, 120);
    db.prepare('UPDATE recipe_ingredient SET name = ?, food_key = ? WHERE id = ?').run(name, foodKeyFor(name), id);
  }
  return getRecipe(r.recipe_id);
}

export function rateRecipe(id: number, p: { rating?: unknown; note?: unknown }) {
  if (!one('SELECT 1 FROM recipe WHERE id = ?', id)) throw new Error('That recipe is gone');
  const rating = Math.round(Number(p.rating));
  if (!(rating >= 1 && rating <= 5)) throw new Error('Pick 1 to 5 stars');
  db.prepare('INSERT INTO recipe_rating (recipe_id, rating, note) VALUES (?, ?, ?)').run(id, rating, typeof p.note === 'string' ? p.note.trim().slice(0, 500) : '');
  return getRecipe(id);
}

export function deleteRating(id: number) {
  db.prepare('DELETE FROM recipe_rating WHERE id = ?').run(id);
}

// ---------------------------------------------------------------- importing from a link

/** Only public web pages: never this Mac or the home network. */
async function assertPublic(url: URL) {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('Paste a web link (https://…)');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  const addrs = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => { throw new Error('That website couldn’t be found'); })).map((a) => a.address);
  const bad = (a: string) => /^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.|::1$|fe80:|fc|fd|::ffff:(127|10|192\.168)\.)/i.test(a) || a === '::';
  if (!addrs.length || addrs.some(bad)) throw new Error('MA only reads public recipe websites');
}

type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
const isRecipe = (n: Json): n is { [k: string]: Json } =>
  !!n && typeof n === 'object' && !Array.isArray(n) && (n['@type'] === 'Recipe' || (Array.isArray(n['@type']) && n['@type'].includes('Recipe')));

function findRecipe(n: Json): { [k: string]: Json } | null {
  if (!n || typeof n !== 'object') return null;
  if (isRecipe(n)) return n;
  for (const v of (Array.isArray(n) ? n : Object.values(n)) as Json[]) {
    const r = findRecipe(v);
    if (r) return r;
  }
  return null;
}

const str = (v: Json | undefined): string => (typeof v === 'string' ? decode(v) : typeof v === 'number' ? String(v) : Array.isArray(v) ? str(v[0]) : v && typeof v === 'object' ? str((v as Record<string, Json>).url ?? (v as Record<string, Json>).text ?? (v as Record<string, Json>).name) : '');

function stepsOf(v: Json | undefined): string[] {
  if (!v) return [];
  if (typeof v === 'string') return decode(v.replace(/<\/(p|li)>|<br\s*\/?>/gi, '\n')).split(/\n|(?<=\.)\s+(?=\d+\.\s)/).map((s) => s.trim()).filter(Boolean);
  if (Array.isArray(v)) return v.flatMap(stepsOf);
  if (typeof v === 'object') {
    const o = v as Record<string, Json>;
    if (o.itemListElement) return stepsOf(o.itemListElement);
    return stepsOf(o.text ?? o.name ?? null);
  }
  return [];
}

/** ISO 8601 duration (PT1H20M) → minutes. */
function minutesOf(v: Json | undefined) {
  const m = typeof v === 'string' && v.match(/P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/i);
  return m ? (Number(m[1] ?? 0) * 1440 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0)) || null : null;
}

const firstNum = (v: Json | undefined) => {
  const m = str(Array.isArray(v) ? v.find((x) => /\d/.test(String(x))) ?? v[0] : v).match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
};

export async function importRecipe(link: unknown): Promise<Recipe> {
  let url: URL;
  try { url = new URL(String(link ?? '').trim()); } catch { throw new Error('Paste a web link (https://…)'); }
  const existing = one<{ id: number }>('SELECT id FROM recipe WHERE url = ?', url.toString());
  if (existing) return getRecipe(existing.id);
  await assertPublic(url);
  const res = await fetch(url, {
    redirect: 'follow', signal: AbortSignal.timeout(20_000),
    headers: { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', accept: 'text/html' },
  }).catch(() => { throw new Error('That page didn’t load. Check the link and try again'); });
  if (res.url) await assertPublic(new URL(res.url));
  if (!res.ok) throw new Error(`That website said no (${res.status}). Type this one in instead`);
  const html = (await res.text()).slice(0, 6_000_000);
  let recipe: { [k: string]: Json } | null = null;
  for (const m of html.matchAll(/<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      recipe = findRecipe(JSON.parse(m[1].replace(/^\s*<!\[CDATA\[|\]\]>\s*$/g, '').trim()) as Json);
    } catch { /* not JSON */ }
    if (recipe) break;
  }
  if (!recipe) throw new Error('That page doesn’t share its recipe in a way MA can read. Type it in instead (you can paste the ingredient list)');
  const ingredients = (Array.isArray(recipe.recipeIngredient) ? recipe.recipeIngredient : Array.isArray(recipe.ingredients) ? recipe.ingredients : []).map(str).filter(Boolean);
  if (!ingredients.length) throw new Error('MA found the recipe but no ingredient list. Type them in instead');
  const servings = Math.max(1, Math.min(40, Math.round(firstNum(recipe.recipeYield) ?? 4)));
  const n = recipe.nutrition && typeof recipe.nutrition === 'object' && !Array.isArray(recipe.nutrition) ? (recipe.nutrition as Record<string, Json>) : null;
  const val = (k: string) => { const m = str(n?.[k]).match(/\d+(?:\.\d+)?/); return m ? Number(m[0]) : NaN; };
  const kcal = val('calories');
  const site = n && Number.isFinite(kcal) && kcal > 0
    ? { kcal, protein: val('proteinContent') || 0, carbs: val('carbohydrateContent') || 0, fat: val('fatContent') || 0, fibre: val('fiberContent') || 0 }
    : null;
  const minutes = minutesOf(recipe.totalTime) ?? (((minutesOf(recipe.prepTime) ?? 0) + (minutesOf(recipe.cookTime) ?? 0)) || null);
  const cat = `${str(recipe.recipeCategory)} ${str(recipe.name)}`.toLowerCase();
  const meal: RecipeMeal = /breakfast|brunch|porridge|overnight oats|pancake|granola|smoothie bowl/.test(cat) ? 'breakfast'
    : /snack|bites|energy ball|protein ball|flapjack|muffin|bar\b/.test(cat) ? 'snack'
      : /lunch|salad|sandwich|wrap/.test(cat) ? 'lunch' : /dinner|main|supper/.test(cat) ? 'dinner' : 'both';
  return saveRecipe(null, {
    name: str(recipe.name) || url.hostname, servings, minutes, meal, ingredients, steps: stepsOf(recipe.recipeInstructions), url: url.toString(), image: str(recipe.image),
  }, { macros: site, servings });
}

// ---------------------------------------------------------------- freezer

interface FreezerRow { id: number; recipe_id: number | null; name: string; portions: number; frozen_on: string }

function freezerList(recipes: Map<number, Recipe>): FreezerItem[] {
  const reserved = new Map(all<{ freezer_id: number; n: number }>('SELECT freezer_id, COUNT(*) AS n FROM plan_slot WHERE freezer_id IS NOT NULL AND eaten_at IS NULL GROUP BY freezer_id').map((x) => [x.freezer_id, x.n]));
  return all<FreezerRow>('SELECT * FROM freezer ORDER BY frozen_on, id')
    .map((f) => ({ id: f.id, recipeId: f.recipe_id, name: f.name, portions: f.portions, frozenOn: f.frozen_on, reserved: reserved.get(f.id) ?? 0, macros: f.recipe_id ? recipes.get(f.recipe_id)?.macros ?? null : null }))
    .filter((f) => f.portions > 0 || f.reserved > 0);
}

export function addFreezer(p: { name?: unknown; portions?: unknown; recipeId?: unknown }) {
  const rid = Number(p.recipeId) || null;
  const r = rid ? one<{ name: string }>('SELECT name FROM recipe WHERE id = ?', rid) : undefined;
  const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim().slice(0, 120) : r?.name;
  if (!name) throw new Error('What are you freezing?');
  db.prepare('INSERT INTO freezer (recipe_id, name, portions, frozen_on) VALUES (?, ?, ?, ?)').run(r ? rid : null, name, Math.max(1, Math.min(50, Math.round(Number(p.portions) || 1))), localDate());
}

export function updateFreezer(id: number, p: { portions?: unknown; name?: unknown }) {
  if (p.portions !== undefined) db.prepare('UPDATE freezer SET portions = ? WHERE id = ?').run(Math.max(0, Math.min(50, Math.round(Number(p.portions) || 0))), id);
  if (typeof p.name === 'string' && p.name.trim()) db.prepare('UPDATE freezer SET name = ? WHERE id = ?').run(p.name.trim().slice(0, 120), id);
}

export function deleteFreezer(id: number) {
  db.prepare('UPDATE plan_slot SET freezer_id = NULL WHERE freezer_id = ? AND eaten_at IS NULL').run(id);
  db.prepare('UPDATE cook SET freezer_id = NULL WHERE freezer_id = ?').run(id);
  db.prepare('DELETE FROM freezer WHERE id = ?').run(id);
}

// ---------------------------------------------------------------- the week's plan

interface SlotRow { date: string; slot: MealSlot; recipe_id: number | null; freezer_id: number | null; note: string; eaten_at: string | null; set_at: string }
interface CookRow { week: string; recipe_id: number; extra: number; cooked_at: string | null; made: number | null; freezer_id: number | null }

const SLOTS: MealSlot[] = MEAL_SLOTS;

/** Put a recipe, a freezer portion or a note in a slot (or clear it). */
export function setSlot(date: string, slot: string, p: { recipeId?: unknown; freezerId?: unknown; note?: unknown; clear?: unknown }) {
  if (!isDate(date) || !SLOTS.includes(slot as MealSlot)) throw new Error('Unknown meal');
  const cur = one<SlotRow>('SELECT * FROM plan_slot WHERE date = ? AND slot = ?', date, slot);
  if (cur?.eaten_at && cur.freezer_id) db.prepare('UPDATE freezer SET portions = portions + 1 WHERE id = ?').run(cur.freezer_id);
  if (cur?.eaten_at) db.prepare('DELETE FROM food_log WHERE plan_slot = ?').run(`${date}|${slot}`);
  if (p.clear) {
    db.prepare('DELETE FROM plan_slot WHERE date = ? AND slot = ?').run(date, slot);
    return;
  }
  const recipeId = Number(p.recipeId) || null;
  const freezerId = Number(p.freezerId) || null;
  if (recipeId && !one('SELECT 1 FROM recipe WHERE id = ?', recipeId)) throw new Error('That recipe is gone');
  if (freezerId) {
    const f = one<FreezerRow>('SELECT * FROM freezer WHERE id = ?', freezerId);
    const reserved = (one<{ n: number }>('SELECT COUNT(*) AS n FROM plan_slot WHERE freezer_id = ? AND eaten_at IS NULL AND NOT (date = ? AND slot = ?)', freezerId, date, slot)?.n ?? 0);
    if (!f || f.portions - reserved < 1) throw new Error('No portions of that left in the freezer');
  }
  const note = typeof p.note === 'string' ? p.note.trim().slice(0, 80) : '';
  if (!recipeId && !freezerId && !note) throw new Error('Pick a recipe, something from the freezer, or write a note');
  db.prepare(`INSERT INTO plan_slot (date, slot, recipe_id, freezer_id, note, eaten_at) VALUES (?, ?, ?, ?, ?, NULL)
    ON CONFLICT(date, slot) DO UPDATE SET recipe_id = excluded.recipe_id, freezer_id = excluded.freezer_id, note = excluded.note, eaten_at = NULL, set_at = datetime('now', 'localtime')`)
    .run(date, slot, recipeId, recipeId ? null : freezerId, note);
}

/** One tap: "ate it". Freezer meals come out of the freezer. */
export function setEaten(date: string, slot: string, eaten: boolean) {
  const cur = one<SlotRow>('SELECT * FROM plan_slot WHERE date = ? AND slot = ?', date, slot);
  if (!cur) throw new Error('Nothing planned there');
  if (!!cur.eaten_at === eaten) return;
  if (cur.freezer_id) db.prepare(`UPDATE freezer SET portions = MAX(0, portions ${eaten ? '- 1' : '+ 1'}) WHERE id = ?`).run(cur.freezer_id);
  db.prepare("UPDATE plan_slot SET eaten_at = ? WHERE date = ? AND slot = ?").run(eaten ? new Date().toISOString() : null, date, slot);
  // The food diary follows: one portion logged, or taken back off.
  const tag = `${date}|${slot}`;
  db.prepare('DELETE FROM food_log WHERE plan_slot = ?').run(tag);
  if (!eaten) return;
  const f = cur.freezer_id ? one<FreezerRow>('SELECT * FROM freezer WHERE id = ?', cur.freezer_id) : undefined;
  const rid = cur.recipe_id ?? f?.recipe_id ?? null;
  const r = rid ? buildRecipes().find((x) => x.id === rid) : undefined;
  const m = r?.macros ?? ZERO;
  db.prepare(`INSERT INTO food_log (date, meal, name, kind, recipe_id, servings, kcal, protein, carbs, fat, fibre, plan_slot)
    VALUES (?, ?, ?, 'plan', ?, 1, ?, ?, ?, ?, ?, ?)`).run(date, slot, r?.name ?? f?.name ?? cur.note ?? 'Planned meal', rid, m.kcal, m.protein, m.carbs, m.fat, m.fibre, tag);
}

/** Copy a whole week's plan (recipes and notes, not freezer portions) to another week. */
export function copyWeek(from: string, to: string) {
  if (!isDate(from) || !isDate(to)) throw new Error('Unknown week');
  const a = mondayOf(from), b = mondayOf(to);
  const rows = all<SlotRow>('SELECT * FROM plan_slot WHERE date >= ? AND date <= ? AND (recipe_id IS NOT NULL OR note <> \'\')', a, addDays(a, 6));
  const ins = db.prepare(`INSERT INTO plan_slot (date, slot, recipe_id, note) VALUES (?, ?, ?, ?) ON CONFLICT(date, slot) DO NOTHING`);
  for (const r of rows) {
    const off = Math.round((new Date(`${r.date}T12:00:00`).getTime() - new Date(`${a}T12:00:00`).getTime()) / 864e5);
    ins.run(addDays(b, off), r.slot, r.recipe_id, r.recipe_id ? '' : r.note);
  }
}

export function setExtra(week: string, recipeId: number, extra: unknown) {
  const w = mondayOf(week);
  db.prepare(`INSERT INTO cook (week, recipe_id, extra) VALUES (?, ?, ?) ON CONFLICT(week, recipe_id) DO UPDATE SET extra = excluded.extra`)
    .run(w, recipeId, Math.max(0, Math.min(20, Math.round(Number(extra) || 0))));
}

/** Batch cooked: anything beyond what the week needs goes in the freezer. */
export function markCooked(week: string, recipeId: number, p: { made?: unknown }) {
  const w = mondayOf(week);
  const r = one<{ name: string; servings: number }>('SELECT name, servings FROM recipe WHERE id = ?', recipeId);
  if (!r) throw new Error('That recipe is gone');
  const needed = one<{ n: number }>('SELECT COUNT(*) AS n FROM plan_slot WHERE recipe_id = ? AND date >= ? AND date <= ?', recipeId, w, addDays(w, 6))?.n ?? 0;
  const c = one<CookRow>('SELECT * FROM cook WHERE week = ? AND recipe_id = ?', w, recipeId);
  if (c?.cooked_at) return;
  const made = p.made !== undefined ? Math.max(1, Math.min(60, Math.round(Number(p.made) || 1))) : needed + (c?.extra ?? 0);
  const spare = made - needed;
  const fid = spare > 0 ? Number(db.prepare('INSERT INTO freezer (recipe_id, name, portions, frozen_on) VALUES (?, ?, ?, ?)').run(recipeId, r.name, spare, localDate()).lastInsertRowid) : null;
  db.prepare(`INSERT INTO cook (week, recipe_id, extra, cooked_at, made, freezer_id) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(week, recipe_id) DO UPDATE SET cooked_at = excluded.cooked_at, made = excluded.made, freezer_id = excluded.freezer_id`)
    .run(w, recipeId, c?.extra ?? 0, new Date().toISOString(), made, fid);
  const portions = spare > 0 ? ` · ${spare} portion${spare === 1 ? '' : 's'} into the freezer 🧊` : '';
  db.prepare("INSERT INTO notification (kind, building_id, text) VALUES ('plane', 'restaurant', ?)").run(`🍳 ${r.name} cooked: ${made} portion${made === 1 ? '' : 's'}${portions}`);
}

export function undoCooked(week: string, recipeId: number) {
  const w = mondayOf(week);
  const c = one<CookRow>('SELECT * FROM cook WHERE week = ? AND recipe_id = ?', w, recipeId);
  if (!c?.cooked_at) return;
  if (c.freezer_id && !one('SELECT 1 FROM plan_slot WHERE freezer_id = ?', c.freezer_id)) db.prepare('DELETE FROM freezer WHERE id = ?').run(c.freezer_id);
  db.prepare('UPDATE cook SET cooked_at = NULL, made = NULL, freezer_id = NULL WHERE week = ? AND recipe_id = ?').run(w, recipeId);
}

function cookList(w: string, slots: SlotRow[], recipes: Map<number, Recipe>): CookItem[] {
  const cooks = new Map(all<CookRow>('SELECT * FROM cook WHERE week = ?', w).map((c) => [c.recipe_id, c]));
  const by = new Map<number, string[]>();
  for (const s of slots) if (s.recipe_id && recipes.has(s.recipe_id)) by.set(s.recipe_id, [...(by.get(s.recipe_id) ?? []), s.date]);
  return [...by.entries()].map(([rid, days]) => {
    const r = recipes.get(rid)!;
    const c = cooks.get(rid);
    return { recipeId: rid, name: r.name, needed: days.length, extra: c?.extra ?? 0, servings: r.servings, minutes: r.minutes, cookedAt: c?.cooked_at ?? null, madePortions: c?.made ?? null, days: [...new Set(days)].sort() };
  }).sort((a, b) => b.needed - a.needed || a.name.localeCompare(b.name));
}

export function kitchenState(weekOf?: string): KitchenState {
  const w = mondayOf(isDate(weekOf) ? weekOf : localDate());
  const recipes = buildRecipes();
  const byId = new Map(recipes.map((r) => [r.id, r]));
  const slots = all<SlotRow>('SELECT * FROM plan_slot WHERE date >= ? AND date <= ?', w, addDays(w, 6));
  const freezer = freezerList(byId);
  const allFreezer = new Map(all<FreezerRow>('SELECT * FROM freezer').map((f) => [f.id, f]));
  const cook = cookList(w, slots, byId);
  const cooked = new Set(cook.filter((c) => c.cookedAt).map((c) => c.recipeId));
  const toSlot = (date: string, slot: MealSlot): PlanSlot => {
    const s = slots.find((x) => x.date === date && x.slot === slot);
    const r = s?.recipe_id ? byId.get(s.recipe_id) : undefined;
    const f = s?.freezer_id ? allFreezer.get(s.freezer_id) : undefined;
    const fr = f?.recipe_id ? byId.get(f.recipe_id) : undefined;
    return {
      date, slot, recipeId: r?.id ?? null, freezerId: f?.id ?? null, note: s?.note ?? '',
      name: r?.name ?? (f ? `🧊 ${f.name}` : s?.note ?? ''), macros: r?.macros ?? fr?.macros ?? null,
      eaten: !!s?.eaten_at, prepped: !!f || (!!r && cooked.has(r.id)),
    };
  };
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(w, i);
    const [breakfast, lunch, dinner, snack] = SLOTS.map((sl) => toSlot(date, sl));
    const totals = { ...ZERO };
    for (const s of [breakfast, lunch, dinner, snack]) if (s.macros) for (const k of Object.keys(totals) as Array<keyof Macros>) totals[k] += s.macros[k];
    return { date, breakfast, lunch, dinner, snack, totals: round(totals) };
  });
  return {
    settings: getSettings(), week: w, days, cook, recipes, freezer,
    freezerPortions: freezer.reduce((n, f) => n + Math.max(0, f.portions - f.reserved), 0),
    lookingUp: (one<{ n: number }>("SELECT COUNT(*) AS n FROM food WHERE status = 'pending'")?.n ?? 0),
    planned: slots.filter((s) => s.recipe_id || s.freezer_id).length,
  };
}

/** Meals planned (recipes or freezer) in a week: the Sunday reset ticks itself at 4. */
export function mealsPlanned(week: string) {
  const w = mondayOf(week);
  return one<{ n: number }>('SELECT COUNT(*) AS n FROM plan_slot WHERE date >= ? AND date <= ? AND (recipe_id IS NOT NULL OR freezer_id IS NOT NULL)', w, addDays(w, 6))?.n ?? 0;
}

// ---------------------------------------------------------------- 🛒 the Market

/** MA's catch-all foods (spices, herbs…) are listed by their own name: cumin and paprika are separate things to buy. */
const GENERIC = new Set(['Spices', 'Fresh herbs', 'Berries', 'Salad leaves', 'Seeds', 'Chilli sauce / paste', 'Curry paste', 'Vinegar', 'Oil', 'Cabbage', 'Mixed veg', 'Noodles (dry)', 'Pasta (dry)', 'Cheddar', 'Hard cheese', 'Bun']);
const tidy = (n: string) => n.charAt(0).toUpperCase() + n.slice(1);
function shopKey(name: string, food: Food | null): { key: string; name: string } {
  if (food && food.source === 'builtin' && !GENERIC.has(food.label)) return { key: food.key, name: food.label.replace(/ \((dry|tinned|tinned, drained|cooked|made up)\)$/, '') };
  if (food && food.source !== 'builtin') return { key: food.key, name: tidy(searchTerms(name)) };
  return { key: `name:${normalise(searchTerms(name)).trim()}`, name: tidy(searchTerms(name)) };
}

const fmtG = (g: number, liquid: boolean) => {
  const u = liquid ? ['ml', 'l'] : ['g', 'kg'];
  if (g >= 1000) return `${Math.round(g / 100) / 10} ${u[1]}`;
  return `${g < 20 ? Math.round(g) : Math.round(g / 5) * 5} ${u[0]}`;
};
const plural = (n: number, w: string) => `${Math.round(n * 10) / 10} ${w}${n > 1 && !w.endsWith('s') ? 's' : ''}`;

/** Everything the week's uncooked batches need, scaled, merged, minus the pantry. */
export function marketState(weekOf?: string): MarketState {
  const w = mondayOf(isDate(weekOf) ? weekOf : localDate());
  const recipes = new Map(buildRecipes().map((r) => [r.id, r]));
  const slots = all<SlotRow>('SELECT * FROM plan_slot WHERE date >= ? AND date <= ?', w, addDays(w, 6));
  const cook = cookList(w, slots, recipes).filter((c) => !c.cookedAt);
  const pantry = new Map(all<{ key: string; name: string; aisle: Aisle }>('SELECT * FROM pantry').map((p) => [p.key, p]));
  const checks = new Set(all<{ key: string }>('SELECT key FROM shop_check WHERE week = ?', w).map((c) => c.key));
  type Acc = { key: string; name: string; aisle: Aisle; grams: number; liquid: boolean; counts: Map<string, number>; from: Set<string>; unitG: number | null; vague: boolean };
  const acc = new Map<string, Acc>();
  for (const c of cook) {
    const r = recipes.get(c.recipeId)!;
    const scale = (c.needed + c.extra) / Math.max(1, r.servings);
    for (const i of r.ingredients) {
      const { key, name } = shopKey(i.name, i.food);
      const a = acc.get(key) ?? { key, name, aisle: i.aisle, grams: 0, liquid: false, counts: new Map(), from: new Set(), unitG: i.food?.unitG ?? null, vague: false };
      a.from.add(r.name);
      const n = i.qty === null ? null : i.qty * scale;
      if (n === null) a.vague = true;
      else if (['tin', 'jar', 'bunch', 'block', 'ball', 'punnet', 'head', 'clove', 'juice', 'zest'].includes(i.unit)) a.counts.set(i.unit, (a.counts.get(i.unit) ?? 0) + n);
      else if (i.unit === 'tsp' || i.unit === 'tbsp') a.counts.set('tbsp', (a.counts.get('tbsp') ?? 0) + (i.unit === 'tsp' ? n / 3 : n));
      else if (i.unit === '') a.counts.set('', (a.counts.get('') ?? 0) + n);
      else if (i.grams !== null) {
        a.grams += i.grams * scale;
        if (i.unit === 'ml' || i.unit === 'l') a.liquid = true;
      } else a.vague = true;
      acc.set(key, a);
    }
  }
  const amount = (a: Acc) => {
    // Spices and oils: you just need to have them, not a weight.
    if (a.aisle === 'spices' && a.grams < 50) return '';
    const parts: string[] = [];
    for (const [u, n] of a.counts) {
      if (u === 'tbsp') parts.push(n < 1 ? `${Math.max(1, Math.round(n * 3))} tsp` : `${Math.ceil(n * 2) / 2} tbsp`);
      else parts.push(u ? plural(Math.ceil(n - 0.05), u) : `${Math.ceil(n - 0.05)}`); // whole tins, cloves, onions
    }
    if (a.grams > 0) parts.push(fmtG(a.grams, a.liquid));
    return parts.join(' + ') || (a.vague ? 'some' : '');
  };
  const items: ShoppingItem[] = [], have: ShoppingItem[] = [];
  for (const a of acc.values()) {
    const it: ShoppingItem = { key: a.key, name: a.name, amount: amount(a), aisle: a.aisle, checked: checks.has(a.key), extra: false, extraId: null, from: [...a.from] };
    (pantry.has(a.key) ? have : items).push(it);
  }
  for (const e of all<{ id: number; name: string; aisle: Aisle; checked: number }>('SELECT * FROM shop_extra WHERE week = ? ORDER BY id', w)) {
    items.push({ key: `extra:${e.id}`, name: e.name, amount: '', aisle: e.aisle, checked: !!e.checked, extra: true, extraId: e.id, from: [] });
  }
  const order = (x: ShoppingItem, y: ShoppingItem) => AISLE_ORDER.indexOf(x.aisle) - AISLE_ORDER.indexOf(y.aisle) || x.name.localeCompare(y.name);
  items.sort(order);
  have.sort(order);
  return {
    week: w, items, have, pantry: [...pantry.values()].map((p): PantryItem => ({ key: p.key, name: p.name, aisle: p.aisle })).sort((x, y) => order(x as ShoppingItem, y as ShoppingItem)),
    left: items.filter((i) => !i.checked).length,
  };
}

export function checkItem(week: string, key: string, checked: boolean) {
  const w = mondayOf(week);
  if (key.startsWith('extra:')) {
    db.prepare('UPDATE shop_extra SET checked = ? WHERE id = ?').run(checked ? 1 : 0, Number(key.slice(6)));
    return;
  }
  if (checked) db.prepare('INSERT OR IGNORE INTO shop_check (week, key) VALUES (?, ?)').run(w, key);
  else db.prepare('DELETE FROM shop_check WHERE week = ? AND key = ?').run(w, key);
}

export function addExtra(week: string, p: { name?: unknown }) {
  const name = typeof p.name === 'string' ? p.name.trim().slice(0, 120) : '';
  if (!name) throw new Error('What do you need?');
  const b = matchBuiltin(name);
  db.prepare('INSERT INTO shop_extra (week, name, aisle) VALUES (?, ?, ?)').run(mondayOf(week), name, b?.aisle ?? guessAisle(name));
}

export function deleteExtra(id: number) {
  db.prepare('DELETE FROM shop_extra WHERE id = ?').run(id);
}

/** "Already have it": it leaves the list, this week and every week, until you say you've run out. */
export function addPantry(p: { key?: unknown; name?: unknown; aisle?: unknown }) {
  const name = typeof p.name === 'string' ? p.name.trim().slice(0, 120) : '';
  if (!name) throw new Error('What do you have?');
  const b = matchBuiltin(name);
  const key = typeof p.key === 'string' && p.key ? p.key : shopKey(name, b ? fromBuiltin(b) : null).key;
  const aisle = (AISLE_ORDER as string[]).includes(String(p.aisle)) ? (p.aisle as Aisle) : (matchBuiltin(name)?.aisle ?? guessAisle(name));
  db.prepare('INSERT INTO pantry (key, name, aisle) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET name = excluded.name').run(key, name, aisle);
}

export function removePantry(key: string) {
  db.prepare('DELETE FROM pantry WHERE key = ?').run(key);
}

/** Done shopping: clear the ticks and the extras you bought. */
export function finishShop(week: string) {
  const w = mondayOf(week);
  db.prepare('DELETE FROM shop_extra WHERE week = ? AND checked = 1').run(w);
  db.prepare('DELETE FROM shop_check WHERE week = ?').run(w);
}

// ---------------------------------------------------------------- XP, reminders, schedule

export function chefActivity() {
  const cooks = all<{ at: string; name: string }>('SELECT c.cooked_at AS at, r.name FROM cook c JOIN recipe r ON r.id = c.recipe_id WHERE c.cooked_at IS NOT NULL');
  const weeks = all<{ week: string; at: string; n: number }>(
    `SELECT date(date, '-' || ((CAST(strftime('%w', date) AS INTEGER) + 6) % 7) || ' days') AS week, MIN(set_at) AS at, COUNT(*) AS n
     FROM plan_slot WHERE recipe_id IS NOT NULL OR freezer_id IS NOT NULL GROUP BY week HAVING n >= 4`);
  const ratings = all<{ at: string; name: string }>('SELECT x.at, r.name FROM recipe_rating x JOIN recipe r ON r.id = x.recipe_id');
  const recipes = all<{ at: string; name: string }>('SELECT created_at AS at, name FROM recipe');
  // Portions that went into the freezer from batch cooking, ever.
  const frozen = all<CookRow>('SELECT * FROM cook WHERE cooked_at IS NOT NULL').reduce((n, c) => {
    const needed = one<{ n: number }>('SELECT COUNT(*) AS n FROM plan_slot WHERE recipe_id = ? AND date >= ? AND date <= ?', c.recipe_id, c.week, addDays(c.week, 6))?.n ?? 0;
    return n + Math.max(0, (c.made ?? 0) - needed);
  }, 0);
  return { cooks, weeks, ratings, recipes, frozen };
}

/** Sunday morning: a heads-up from the Restaurant if the freezer is running low. */
export function kitchenReminders(now = new Date()) {
  if (now.getDay() !== 0 || now.getHours() < 10) return;
  const today = localDate(now);
  const flags = getDoc<{ freezer?: string }>('kitchen_flags', {});
  if (flags.freezer === today) return;
  flags.freezer = today;
  setDoc('kitchen_flags', flags);
  if (!one('SELECT 1 FROM recipe LIMIT 1')) return;
  const s = getSettings();
  const free = freezerList(new Map()).reduce((n, f) => n + Math.max(0, f.portions - f.reserved), 0);
  if (free < s.freezerLow) {
    db.prepare("INSERT INTO notification (kind, building_id, text) VALUES ('bubble', 'restaurant', ?)")
      .run(free ? `Freezer's down to ${free} portion${free === 1 ? '' : 's'} 🧊 Cook a little extra this week` : 'The freezer is empty 🧊 Cook a few extra portions this week');
  }
}

export function startKitchenSchedule() {
  // Food lookups waiting from last time carry on.
  setInterval(() => { lookupNext().catch(() => {}); }, 7_000);
}

export { addDays, buildRecipes, resolve as resolveFood, ZERO, round as roundMacros, gramsOf };
export type { Resolved, FoodRow };
