// Deterministic allergen + diet screen over free-text ingredient names.
// Allergen groups follow the EU 14 major allergens (Regulation 1169/2011, Annex II).
// The screen is deliberately conservative: a hit means "a human must check this".

export const ALLERGENS = {
  gluten: {
    terms: ['wheat', 'wholewheat', 'flour', 'barley', 'rye', 'spelt', 'semolina', 'couscous', 'bulgur', 'bread', 'breadcrumb', 'panko',
      'pasta', 'spaghetti', 'penne', 'fusilli', 'linguine', 'tagliatelle', 'lasagne', 'lasagna', 'macaroni', 'noodle',
      'tortilla', 'pita', 'naan', 'pastry', 'filo', 'phyllo', 'puff pastry', 'cracker', 'biscuit', 'cake', 'seitan',
      'soy sauce', 'beer', 'malt', 'farro', 'orzo', 'gnocchi', 'croissant', 'bun', 'baguette', 'oats', 'oat', 'porridge'],
    exclude: ['gluten-free', 'gluten free', 'rice noodle', 'tamari', 'buckwheat', 'oat milk'],
  },
  crustaceans: { terms: ['shrimp', 'prawn', 'crab', 'crabmeat', 'lobster', 'crayfish', 'langoustine', 'scampi', 'krill'], exclude: [] },
  eggs: { terms: ['egg', 'mayonnaise', 'mayo', 'aioli', 'meringue', 'hollandaise', 'custard', 'brioche'], exclude: ['eggplant', 'egg-free', 'vegan mayo'] },
  fish: {
    terms: ['fish', 'salmon', 'tuna', 'cod', 'haddock', 'hake', 'pollock', 'mackerel', 'sardine', 'anchovy', 'anchovies', 'trout', 'tilapia',
      'sea bass', 'seabass', 'halibut', 'herring', 'plaice', 'sole', 'monkfish', 'worcestershire', 'fish sauce', 'caesar dressing'],
    exclude: ['fish-free'],
  },
  peanuts: { terms: ['peanut', 'groundnut', 'satay', 'monkey nut'], exclude: [] },
  soy: { terms: ['soy', 'soya', 'tofu', 'edamame', 'tempeh', 'miso', 'tamari'], exclude: [] },
  milk: {
    terms: ['milk', 'butter', 'cheese', 'cream', 'yogurt', 'yoghurt', 'ghee', 'parmesan', 'parmigiano', 'mozzarella', 'feta',
      'ricotta', 'mascarpone', 'cheddar', 'gruyere', 'halloumi', 'paneer', 'whey', 'creme fraiche', 'crème fraîche', 'kefir',
      'quark', 'buttermilk', 'cheesecake', 'custard', 'bechamel', 'béchamel', 'pecorino', 'gouda', 'brie', 'camembert', 'labneh', 'skyr'],
    exclude: ['coconut milk', 'oat milk', 'almond milk', 'soy milk', 'soya milk', 'rice milk', 'peanut butter', 'almond butter',
      'cashew butter', 'nut butter', 'cocoa butter', 'butternut', 'butter bean', 'cream of tartar', 'coconut cream', 'dairy-free', 'vegan'],
  },
  tree_nuts: {
    terms: ['almond', 'hazelnut', 'walnut', 'cashew', 'pecan', 'pistachio', 'macadamia', 'brazil nut', 'pine nut', 'praline',
      'marzipan', 'frangipane', 'nougat', 'pesto', 'nutella', 'gianduja', 'mixed nuts', 'nuts', 'nut butter', 'amaretto', 'dukkah'],
    exclude: ['nutmeg', 'butternut', 'coconut', 'water chestnut', 'doughnut', 'donut', 'nutritional yeast', 'nut-free', 'nut free'],
  },
  celery: { terms: ['celery', 'celeriac', 'celery salt'], exclude: [] },
  mustard: { terms: ['mustard', 'dijon'], exclude: [] },
  sesame: { terms: ['sesame', 'tahini', 'hummus', 'houmous', 'halva', 'za\'atar', 'zaatar', 'gomasio', 'furikake'], exclude: [] },
  sulphites: { terms: ['wine', 'sulphite', 'sulfite', 'dried apricot', 'balsamic', 'vinegar'], exclude: ['wine-free'] },
  lupin: { terms: ['lupin', 'lupine'], exclude: [] },
  molluscs: { terms: ['mussel', 'clam', 'oyster', 'squid', 'calamari', 'octopus', 'scallop', 'snail', 'escargot', 'cockle', 'whelk', 'oyster sauce'], exclude: [] },
};

// Friendly aliases users actually type.
const ALIASES = {
  nuts: ['tree_nuts', 'peanuts'], nut: ['tree_nuts', 'peanuts'], 'tree nuts': ['tree_nuts'], treenuts: ['tree_nuts'],
  peanut: ['peanuts'], dairy: ['milk'], lactose: ['milk'], egg: ['eggs'], shellfish: ['crustaceans', 'molluscs'],
  seafood: ['fish', 'crustaceans', 'molluscs'], wheat: ['gluten'], celiac: ['gluten'], coeliac: ['gluten'], soya: ['soy'],
  sulfites: ['sulphites'], mollusks: ['molluscs'],
};

const MEAT = ['chicken', 'beef', 'pork', 'lamb', 'mutton', 'veal', 'turkey', 'duck', 'goose', 'bacon', 'ham', 'sausage', 'chorizo',
  'salami', 'pepperoni', 'prosciutto', 'pancetta', 'mince', 'steak', 'venison', 'rabbit', 'lard', 'gelatin', 'gelatine',
  'stock cube', 'beef stock', 'chicken stock', 'bone broth', 'anchovy', 'anchovies', 'guanciale', 'meatball', 'liver', 'kidney', 'oxtail'];
const PORK = ['pork', 'bacon', 'ham', 'chorizo', 'salami', 'pepperoni', 'prosciutto', 'pancetta', 'lard', 'gelatin', 'gelatine', 'guanciale'];
const ANIMAL_EXTRA = ['honey', 'egg', 'mayonnaise', 'ghee', 'whey'];
const VEG_EXCLUDE = ['vegetable stock', 'veg stock', 'vegan', 'plant-based', 'meat-free', 'meatless', 'egg-free', 'dairy-free', 'kidney bean', 'mock duck'];

export const DIETS = {
  vegetarian: { terms: [...MEAT, ...ALLERGENS.fish.terms, ...ALLERGENS.crustaceans.terms, ...ALLERGENS.molluscs.terms], exclude: VEG_EXCLUDE },
  pescatarian: { terms: MEAT.filter((t) => !t.startsWith('anchov')), exclude: VEG_EXCLUDE },
  vegan: {
    terms: [...MEAT, ...ALLERGENS.fish.terms, ...ALLERGENS.crustaceans.terms, ...ALLERGENS.molluscs.terms,
      ...ALLERGENS.milk.terms, ...ALLERGENS.eggs.terms, ...ANIMAL_EXTRA],
    exclude: [...VEG_EXCLUDE, ...ALLERGENS.milk.exclude, ...ALLERGENS.eggs.exclude],
  },
  no_pork: { terms: PORK, exclude: [] },
  halal: { terms: [...PORK, 'wine', 'beer', 'rum', 'brandy', 'sherry', 'mirin'], exclude: [] },
};

const normalize = (s) => ` ${String(s).toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}' -]+/gu, ' ').replace(/\s+/g, ' ')} `;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** True if `term` occurs in `text` as whole word(s), allowing a plural suffix ("eggs", "anchovies"). */
function hasTerm(text, term) {
  return new RegExp(`(?<=\\s)${escapeRe(term)}(?:s|es)?(?=\\s)`, 'u').test(text);
}

function screen(ingredient, rule) {
  let text = normalize(ingredient);
  for (const ex of rule.exclude) text = text.split(normalize(ex).trim()).join(' ');
  return rule.terms.filter((t) => hasTerm(text, normalize(t).trim()));
}

export function resolveAllergens(requested) {
  const groups = new Set();
  const unknown = [];
  for (const raw of requested) {
    const key = raw.trim().toLowerCase().replace(/[-\s]+/g, (m) => (m.includes('-') ? '_' : ' '));
    if (ALLERGENS[key]) groups.add(key);
    else if (ALLERGENS[key.replace(/ /g, '_')]) groups.add(key.replace(/ /g, '_'));
    else if (ALIASES[key]) ALIASES[key].forEach((g) => groups.add(g));
    else unknown.push(raw);
  }
  return { groups: [...groups], unknown };
}

export function checkAllergens({ ingredients, allergens = [], diets = [] }) {
  const { groups, unknown } = resolveAllergens(allergens);
  const findings = [];
  for (const ing of ingredients) {
    for (const g of groups) {
      const hits = screen(ing, ALLERGENS[g]);
      if (hits.length) findings.push({ ingredient: ing, type: 'allergen', group: g, matched: hits });
    }
    for (const d of diets) {
      const rule = DIETS[d.trim().toLowerCase().replace(/[-\s]+/g, '_')];
      if (!rule) continue;
      const hits = screen(ing, rule);
      if (hits.length) findings.push({ ingredient: ing, type: 'diet', group: d, matched: hits });
    }
  }
  const unknownDiets = diets.filter((d) => !DIETS[d.trim().toLowerCase().replace(/[-\s]+/g, '_')]);
  return {
    safe: findings.length === 0,
    checked: { allergen_groups: groups, diets: diets.filter((d) => !unknownDiets.includes(d)) },
    findings,
    unknown_allergens: unknown,
    unknown_diets: unknownDiets,
    note: 'Keyword screen only. Always also check packaged-product labels (e.g. stock cubes, sauces) for traces.',
  };
}
