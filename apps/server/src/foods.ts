/**
 * MA's own food list: everyday vegetarian ingredients with typical UK values per 100 g
 * (dry weight for rice, pasta, grains and dried pulses; drained weight for tinned pulses).
 * Anything not here is looked up in Open Food Facts. Anna can correct any value.
 */
import type { Aisle } from '@ma/shared';

/** [keywords (singular, lowercase), label, kcal, protein, carbs, fat, fibre, grams in one, aisle] */
type Row = [string[], string, number, number, number, number, number, number | null, Aisle];

const ROWS: Row[] = [
  // ---- fruit & veg
  [['onion', 'red onion', 'brown onion'], 'Onion', 40, 1.1, 9.3, 0.1, 1.7, 150, 'veg'],
  [['shallot'], 'Shallot', 72, 2.5, 17, 0.1, 3.2, 30, 'veg'],
  [['spring onion', 'scallion', 'green onion'], 'Spring onion', 32, 1.8, 7.3, 0.2, 2.6, 15, 'veg'],
  [['garlic'], 'Garlic', 149, 6.4, 33, 0.5, 2.1, 5, 'veg'],
  [['ginger'], 'Ginger', 80, 1.8, 18, 0.8, 2, 15, 'veg'],
  [['tomato'], 'Tomato', 18, 0.9, 3.9, 0.2, 1.2, 90, 'veg'],
  [['cherry tomato'], 'Cherry tomatoes', 18, 0.9, 3.9, 0.2, 1.2, 15, 'veg'],
  [['pepper', 'bell pepper', 'red pepper', 'yellow pepper', 'green pepper'], 'Pepper', 31, 1, 6, 0.3, 2.1, 160, 'veg'],
  [['courgette', 'zucchini'], 'Courgette', 17, 1.2, 3.1, 0.3, 1, 200, 'veg'],
  [['aubergine', 'eggplant'], 'Aubergine', 25, 1, 5.9, 0.2, 3, 300, 'veg'],
  [['mushroom'], 'Mushrooms', 22, 3.1, 3.3, 0.3, 1, 15, 'veg'],
  [['spinach'], 'Spinach', 23, 2.9, 3.6, 0.4, 2.2, null, 'veg'],
  [['kale', 'cavolo nero'], 'Kale', 49, 4.3, 8.8, 0.9, 3.6, null, 'veg'],
  [['broccoli', 'tenderstem'], 'Broccoli', 34, 2.8, 6.6, 0.4, 2.6, 300, 'veg'],
  [['cauliflower', 'cauliflower rice'], 'Cauliflower', 25, 1.9, 5, 0.3, 2, 600, 'veg'],
  [['carrot'], 'Carrot', 41, 0.9, 9.6, 0.2, 2.8, 80, 'veg'],
  [['sweet potato'], 'Sweet potato', 86, 1.6, 20, 0.1, 3, 250, 'veg'],
  [['potato', 'new potato', 'baby potato'], 'Potato', 77, 2, 17, 0.1, 2.2, 200, 'veg'],
  [['butternut', 'squash', 'pumpkin'], 'Butternut squash', 45, 1, 12, 0.1, 2, 1000, 'veg'],
  [['cabbage', 'red cabbage', 'pak choi', 'bok choy'], 'Cabbage', 25, 1.3, 5.8, 0.1, 2.5, 800, 'veg'],
  [['celery'], 'Celery', 16, 0.7, 3, 0.2, 1.6, 40, 'veg'],
  [['cucumber'], 'Cucumber', 15, 0.7, 3.6, 0.1, 0.5, 300, 'veg'],
  [['lettuce', 'salad leaves', 'rocket', 'mixed leaves', 'little gem'], 'Salad leaves', 15, 1.4, 2.9, 0.2, 1.3, null, 'veg'],
  [['avocado'], 'Avocado', 160, 2, 8.5, 14.7, 6.7, 150, 'veg'],
  [['green bean', 'fine bean', 'runner bean'], 'Green beans', 31, 1.8, 7, 0.2, 2.7, null, 'veg'],
  [['leek'], 'Leek', 61, 1.5, 14, 0.3, 1.8, 200, 'veg'],
  [['beetroot', 'beet'], 'Beetroot', 43, 1.6, 10, 0.2, 2.8, 80, 'veg'],
  [['asparagus'], 'Asparagus', 20, 2.2, 3.9, 0.1, 2.1, 20, 'veg'],
  [['lemon'], 'Lemon', 29, 1.1, 9.3, 0.3, 2.8, 100, 'veg'],
  [['lime'], 'Lime', 30, 0.7, 10.5, 0.2, 2.8, 60, 'veg'],
  [['banana'], 'Banana', 89, 1.1, 23, 0.3, 2.6, 120, 'veg'],
  [['apple'], 'Apple', 52, 0.3, 14, 0.2, 2.4, 180, 'veg'],
  [['berry', 'blueberry', 'raspberry', 'strawberry'], 'Berries', 50, 0.8, 12, 0.3, 2.4, null, 'veg'],
  [['chilli', 'red chilli', 'green chilli', 'jalapeno'], 'Chilli', 40, 1.9, 9, 0.4, 1.5, 10, 'veg'],
  [['coriander', 'parsley', 'basil', 'mint', 'dill', 'chive', 'fresh herb'], 'Fresh herbs', 23, 2.1, 3.7, 0.5, 2.8, null, 'veg'],

  // ---- dairy, eggs & chilled
  [['tofu', 'firm tofu', 'extra firm tofu'], 'Tofu', 144, 15.8, 2.8, 8.7, 2.3, 280, 'chilled'],
  [['smoked tofu'], 'Smoked tofu', 146, 16.9, 1.9, 7.7, 0.8, 225, 'chilled'],
  [['silken tofu'], 'Silken tofu', 55, 5, 2, 3, 0.2, 300, 'chilled'],
  [['tempeh'], 'Tempeh', 192, 20.3, 7.6, 10.8, 5, 200, 'chilled'],
  [['seitan'], 'Seitan', 120, 21, 4, 2, 0.6, null, 'chilled'],
  [['paneer'], 'Paneer', 321, 21, 3.6, 25, 0, 225, 'chilled'],
  [['halloumi'], 'Halloumi', 321, 21, 2, 25, 0, 225, 'chilled'],
  [['feta'], 'Feta', 264, 14, 4, 21, 0, 200, 'chilled'],
  [['cheddar', 'cheese', 'grated cheese'], 'Cheddar', 416, 25, 0.1, 34.9, 0, null, 'chilled'],
  [['mozzarella'], 'Mozzarella', 254, 18, 2, 19, 0, 125, 'chilled'],
  [['parmesan', 'italian hard cheese', 'pecorino', 'grana padano'], 'Hard cheese', 392, 36, 0, 26, 0, null, 'chilled'],
  [['cottage cheese'], 'Cottage cheese', 98, 11, 3.4, 4.3, 0, null, 'chilled'],
  [['cream cheese'], 'Cream cheese', 250, 5, 4, 24, 0, null, 'chilled'],
  [['ricotta'], 'Ricotta', 174, 11, 3, 13, 0, null, 'chilled'],
  [['greek yoghurt', 'greek style yoghurt'], 'Greek yoghurt', 97, 9, 3.6, 5, 0, null, 'chilled'],
  [['fat free greek yoghurt', '0% greek yoghurt', 'skyr', 'quark'], 'Fat-free yoghurt / skyr', 62, 10.5, 4, 0.2, 0, null, 'chilled'],
  [['yoghurt', 'natural yoghurt', 'plain yoghurt'], 'Natural yoghurt', 61, 3.5, 4.7, 3.3, 0, null, 'chilled'],
  [['milk', 'semi skimmed milk', 'whole milk'], 'Milk', 50, 3.5, 4.8, 1.8, 0, null, 'chilled'],
  [['oat milk', 'oat drink'], 'Oat milk', 45, 0.5, 6.6, 1.5, 0.8, null, 'chilled'],
  [['soy milk', 'soya milk', 'soya drink'], 'Soya milk', 40, 3.3, 1.8, 1.8, 0.5, null, 'chilled'],
  [['almond milk', 'almond drink'], 'Almond milk', 15, 0.5, 0.3, 1.2, 0.2, null, 'chilled'],
  [['butter'], 'Butter', 717, 0.9, 0.1, 81, 0, null, 'chilled'],
  [['double cream', 'cream', 'single cream'], 'Cream', 340, 2, 3, 35, 0, null, 'chilled'],
  [['creme fraiche', 'sour cream'], 'Crème fraîche', 290, 2.4, 2.8, 30, 0, null, 'chilled'],
  [['egg'], 'Egg', 143, 12.6, 0.7, 9.5, 0, 58, 'chilled'],
  [['hummus', 'houmous'], 'Hummus', 237, 7.4, 14, 17, 6, null, 'chilled'],
  [['fresh pasta', 'tortellini', 'gnocchi'], 'Fresh pasta', 250, 9, 45, 3, 2.5, null, 'chilled'],

  // ---- bakery
  [['bread', 'wholemeal bread', 'sourdough', 'brown bread'], 'Bread', 247, 12.5, 41, 3.4, 7, 40, 'bakery'],
  [['white bread'], 'White bread', 265, 9, 49, 3.2, 2.7, 40, 'bakery'],
  [['wrap', 'tortilla'], 'Wrap', 310, 8.5, 52, 7.5, 3.5, 60, 'bakery'],
  [['pitta', 'pita'], 'Pitta', 275, 9, 55, 1.2, 2.2, 60, 'bakery'],
  [['naan'], 'Naan', 290, 9, 50, 6, 2, 130, 'bakery'],
  [['bagel'], 'Bagel', 257, 10, 50, 1.6, 2.3, 85, 'bakery'],
  [['burger bun', 'brioche bun', 'roll'], 'Bun', 270, 9, 48, 4.5, 2.5, 60, 'bakery'],

  // ---- tins, jars & dry (dry weights unless tinned)
  [['chopped tomato', 'tinned tomato', 'plum tomato', 'canned tomato', 'crushed tomato'], 'Chopped tomatoes', 21, 1.1, 3.5, 0.2, 1, 400, 'cupboard'],
  [['passata'], 'Passata', 24, 1.3, 4.5, 0.1, 1, null, 'cupboard'],
  [['tomato puree', 'tomato paste'], 'Tomato purée', 82, 4.3, 19, 0.5, 4.1, null, 'cupboard'],
  [['lentil', 'red lentil', 'green lentil', 'puy lentil', 'brown lentil', 'dried lentil'], 'Lentils (dry)', 318, 24, 48, 1.5, 10.8, null, 'cupboard'],
  [['cooked lentil', 'tinned lentil', 'canned lentil'], 'Lentils (cooked)', 116, 9, 20, 0.4, 8, 240, 'cupboard'],
  [['chickpea', 'garbanzo', 'tinned chickpea'], 'Chickpeas (tinned, drained)', 120, 7, 14, 2.5, 5, 240, 'cupboard'],
  [['dried chickpea'], 'Chickpeas (dry)', 364, 19, 61, 6, 17, null, 'cupboard'],
  [['black bean'], 'Black beans (tinned)', 114, 7, 15, 0.5, 7, 240, 'cupboard'],
  [['kidney bean'], 'Kidney beans (tinned)', 110, 7, 15, 0.5, 6.5, 240, 'cupboard'],
  [['butter bean', 'lima bean'], 'Butter beans (tinned)', 103, 7, 13, 0.5, 5, 240, 'cupboard'],
  [['cannellini', 'haricot', 'white bean', 'borlotti', 'pinto bean', 'mixed bean'], 'White beans (tinned)', 100, 7, 13, 0.5, 6, 240, 'cupboard'],
  [['baked bean'], 'Baked beans', 80, 4.7, 12.5, 0.2, 3.8, 415, 'cupboard'],
  [['rice', 'basmati', 'jasmine rice', 'long grain rice', 'arborio', 'risotto rice'], 'Rice (dry)', 355, 7, 78, 1, 1.5, null, 'cupboard'],
  [['brown rice', 'wholegrain rice'], 'Brown rice (dry)', 350, 7.5, 74, 2.7, 3.5, null, 'cupboard'],
  [['pasta', 'spaghetti', 'penne', 'fusilli', 'linguine', 'rigatoni', 'macaroni', 'orzo', 'lasagne sheet'], 'Pasta (dry)', 355, 12.5, 71, 1.5, 3, null, 'cupboard'],
  [['wholewheat pasta', 'wholemeal pasta', 'whole wheat pasta'], 'Wholewheat pasta (dry)', 340, 13, 63, 2.5, 9, null, 'cupboard'],
  [['red lentil pasta', 'lentil pasta', 'chickpea pasta', 'edamame pasta'], 'Pulse pasta (dry)', 340, 22, 50, 2, 8, null, 'cupboard'],
  [['noodle', 'egg noodle', 'udon', 'soba'], 'Noodles (dry)', 370, 12, 72, 3, 3, null, 'cupboard'],
  [['rice noodle', 'vermicelli'], 'Rice noodles (dry)', 360, 6, 80, 0.6, 1.5, null, 'cupboard'],
  [['quinoa'], 'Quinoa (dry)', 368, 14, 64, 6, 7, null, 'cupboard'],
  [['couscous'], 'Couscous (dry)', 376, 12.8, 77, 0.6, 5, null, 'cupboard'],
  [['bulgur', 'bulgar'], 'Bulgur wheat (dry)', 342, 12, 76, 1.3, 12.5, null, 'cupboard'],
  [['oat', 'rolled oat', 'porridge oat'], 'Oats', 375, 11, 60, 8, 9, null, 'cupboard'],
  [['coconut cream', 'creamed coconut'], 'Coconut cream', 330, 3.3, 6, 34, 0, 160, 'cupboard'],
  [['coconut milk'], 'Coconut milk', 197, 1.6, 2.8, 20, 0, 400, 'cupboard'],
  [['light coconut milk', 'reduced fat coconut milk'], 'Light coconut milk', 75, 0.8, 1.5, 7, 0, 400, 'cupboard'],
  [['peanut butter'], 'Peanut butter', 600, 25, 13, 50, 6.5, null, 'cupboard'],
  [['tahini'], 'Tahini', 595, 17, 21, 54, 9, null, 'cupboard'],
  [['cashew'], 'Cashews', 585, 18, 26, 48, 3.3, null, 'cupboard'],
  [['almond', 'flaked almond', 'ground almond'], 'Almonds', 579, 21, 22, 50, 12.5, null, 'cupboard'],
  [['walnut', 'pecan'], 'Walnuts', 654, 15, 14, 65, 6.7, null, 'cupboard'],
  [['peanut'], 'Peanuts', 567, 26, 16, 49, 8.5, null, 'cupboard'],
  [['chia'], 'Chia seeds', 486, 17, 42, 31, 34, null, 'cupboard'],
  [['pumpkin seed', 'sunflower seed', 'mixed seed'], 'Seeds', 559, 28, 12, 49, 6, null, 'cupboard'],
  [['sesame seed'], 'Sesame seeds', 573, 18, 23, 50, 12, null, 'cupboard'],
  [['flaxseed', 'linseed', 'ground flax'], 'Flaxseed', 534, 18, 29, 42, 27, null, 'cupboard'],
  [['stock cube', 'stock pot', 'bouillon'], 'Stock cube', 250, 10, 25, 12, 1, 10, 'cupboard'],
  [['stock', 'vegetable stock', 'veg stock', 'broth'], 'Vegetable stock (made up)', 5, 0.2, 0.6, 0.2, 0, null, 'cupboard'],
  [['soy sauce', 'tamari', 'soya sauce'], 'Soy sauce', 53, 8, 4.9, 0.6, 0.8, null, 'cupboard'],
  [['honey'], 'Honey', 304, 0.3, 82, 0, 0, null, 'cupboard'],
  [['maple syrup', 'agave'], 'Maple syrup', 260, 0, 67, 0, 0, null, 'cupboard'],
  [['sugar', 'brown sugar', 'caster sugar'], 'Sugar', 400, 0, 100, 0, 0, null, 'cupboard'],
  [['flour', 'plain flour', 'self raising flour'], 'Flour', 340, 10, 72, 1.5, 3, null, 'cupboard'],
  [['cornflour', 'cornstarch'], 'Cornflour', 381, 0.3, 91, 0.1, 0.9, null, 'cupboard'],
  [['nutritional yeast'], 'Nutritional yeast', 380, 50, 36, 4, 20, null, 'cupboard'],
  [['curry paste', 'thai red curry paste', 'thai green curry paste', 'korma paste', 'tikka paste'], 'Curry paste', 150, 2, 10, 11, 3, null, 'cupboard'],
  [['miso'], 'Miso', 199, 12, 26, 6, 5.4, null, 'cupboard'],
  [['harissa', 'gochujang', 'sriracha', 'chilli sauce', 'sweet chilli'], 'Chilli sauce / paste', 150, 2, 25, 4, 3, null, 'cupboard'],
  [['pesto'], 'Pesto', 450, 5, 6, 45, 1.5, null, 'cupboard'],
  [['olive'], 'Olives', 145, 1, 4, 15, 3.3, null, 'cupboard'],
  [['sweetcorn', 'corn'], 'Sweetcorn', 86, 3.3, 19, 1.4, 2.7, 200, 'cupboard'],
  [['protein powder', 'whey', 'pea protein'], 'Protein powder', 380, 75, 8, 6, 3, null, 'cupboard'],
  [['vinegar', 'balsamic', 'rice vinegar', 'cider vinegar'], 'Vinegar', 20, 0, 1, 0, 0, null, 'spices'],
  [['mustard', 'dijon'], 'Mustard', 66, 4, 6, 3.5, 3, null, 'cupboard'],

  // ---- herbs, spices & oils (tiny amounts: these hardly move the macros)
  [['oil', 'olive oil', 'vegetable oil', 'rapeseed oil', 'sunflower oil', 'sesame oil', 'coconut oil', 'extra virgin olive oil'], 'Oil', 884, 0, 0, 100, 0, null, 'spices'],
  [['salt', 'sea salt'], 'Salt', 0, 0, 0, 0, 0, null, 'spices'],
  [['black pepper', 'peppercorn', 'ground pepper', 'cayenne', 'pepper flake', 'chilli flake', 'chili flake', 'paprika', 'smoked paprika',
    'cumin', 'turmeric', 'garam masala', 'curry powder', 'coriander seed', 'ground coriander', 'cinnamon', 'oregano', 'dried herb', 'mixed herb',
    'thyme', 'rosemary', 'bay leaf', 'nutmeg', 'cardamom', 'clove', 'five spice', 'chilli powder', 'garlic powder', 'onion powder', 'za\'atar',
    'sumac', 'fennel seed', 'mustard seed', 'cajun', 'italian seasoning', 'fajita seasoning', 'spice'], 'Spices', 280, 12, 45, 10, 30, null, 'spices'],

  // ---- frozen
  [['pea', 'frozen pea', 'petit pois'], 'Peas', 81, 5.4, 14, 0.4, 5.1, null, 'frozen'],
  [['edamame', 'soya bean', 'soybean'], 'Edamame', 121, 11.9, 8.9, 5.2, 5.2, null, 'frozen'],
  [['quorn', 'quorn mince', 'quorn pieces', 'meat free mince', 'vegan mince', 'plant based mince'], 'Quorn / veggie mince', 105, 14.5, 4.5, 2, 5.5, null, 'frozen'],
  [['frozen veg', 'mixed veg', 'stir fry veg', 'frozen vegetable', 'mixed vegetable'], 'Mixed veg', 50, 3, 7, 0.5, 3, null, 'frozen'],
  [['frozen berry', 'frozen fruit'], 'Frozen berries', 50, 0.8, 12, 0.3, 2.4, null, 'frozen'],
];

export interface BuiltinFood { key: string; label: string; kcal: number; protein: number; carbs: number; fat: number; fibre: number; unitG: number | null; aisle: Aisle; keywords: string[] }

export const BUILTIN: BuiltinFood[] = ROWS.map(([keywords, label, kcal, protein, carbs, fat, fibre, unitG, aisle]) => ({
  key: `ma:${label.toLowerCase()}`, label, kcal, protein, carbs, fat, fibre, unitG, aisle, keywords,
}));

/** Spelling variants and plurals, so "Greek yogurt", "chillies" and "tomatoes" all match. Padded with spaces. */
export function normalise(name: string): string {
  return ` ${name.toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/yogurt/g, 'yoghurt').replace(/\bchil(i|e|li)/g, 'chilli')
    .replace(/[^a-z0-9%' ]+/g, ' ')
    .split(/\s+/).filter(Boolean).map((w) => w
      .replace(/^chillies$/, 'chilli').replace(/(tomato|potato|mango)es$/, '$1').replace(/^(lea|hal|loa)ves$/, '$1f').replace(/ies$/, 'y').replace(/(ch|sh|x)es$/, '$1').replace(/([^su])s$/, '$1'))
    .join(' ')} `;
}

/** Every keyword (normalised the same way), longest first, so "peanut butter" beats "butter". */
const INDEX = BUILTIN.flatMap((f) => f.keywords.map((k) => ({ k: normalise(k), f }))).sort((a, b) => b.k.length - a.k.length);

/** Whole-word match against MA's list: the food named first wins ("cashews to mix with the sesame seeds" is cashews),
 * and of names that overlap, the longer one ("peanut butter", not "peanut"; "red pepper flakes" are flakes). */
export function matchBuiltin(name: string): BuiltinFood | null {
  const n = normalise(name);
  const hits = INDEX.flatMap(({ k, f }) => { const at = n.indexOf(k); return at >= 0 ? [{ at, end: at + k.length, f }] : []; });
  if (!hits.length) return null;
  // The first food named, and of the names that overlap it, the longest.
  const first = hits.reduce((a, b) => (b.at < a.at ? b : a));
  return hits.filter((h) => h.at < first.end && h.end > first.at).reduce((a, b) => (b.end - b.at > a.end - a.at ? b : a)).f;
}

/** Which aisle an unknown ingredient most likely lives in. */
export function guessAisle(name: string): 'veg' | 'chilled' | 'bakery' | 'cupboard' | 'spices' | 'frozen' | 'drinks' | 'household' | 'other' {
  const n = normalise(name);
  if (/ frozen /.test(n)) return 'frozen';
  if (/ (juice|water|tea|coffee|kombucha) /.test(n)) return 'drinks';
  if (/ (foil|cling|bag|kitchen roll|washing|soap|bin) /.test(n)) return 'household';
  if (/ (yoghurt|cheese|milk|cream|tofu|egg) /.test(n)) return 'chilled';
  if (/ (tin|jar|dried|sauce|paste|tinned|canned) /.test(n)) return 'cupboard';
  if (/ (fresh|leaf|leaves|root) /.test(n)) return 'veg';
  return 'other';
}
