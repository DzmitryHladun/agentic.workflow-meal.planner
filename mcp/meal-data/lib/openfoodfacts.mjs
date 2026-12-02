// Open Food Facts nutrition lookup via the search service
// (https://search.openfoodfacts.org). Results are medians over matching products,
// throttled and cached on disk to respect the public API.
import { cacheGet, cacheSet, createThrottle, fetchJson } from './http.mjs';

const SEARCH = 'https://search.openfoodfacts.org/search';
const TTL_DAYS = 30;
const throttle = createThrottle(1200);

const FIELDS = {
  kcal_100g: 'energy-kcal_100g',
  protein_g_100g: 'proteins_100g',
  fat_g_100g: 'fat_100g',
  carbs_g_100g: 'carbohydrates_100g',
  sugars_g_100g: 'sugars_100g',
  fiber_g_100g: 'fiber_100g',
  salt_g_100g: 'salt_100g',
};

export function median(values) {
  const v = values.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((a, b) => a - b);
  if (v.length === 0) return null;
  const mid = Math.floor(v.length / 2);
  const m = v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
  return Math.round(m * 10) / 10;
}

/** Aggregates search hits into one per-100g nutrition profile. Exported for tests. */
export function aggregateHits(name, hits) {
  const usable = hits.filter((h) => {
    const kcal = h.nutriments?.['energy-kcal_100g'];
    return typeof kcal === 'number' && kcal >= 0 && kcal <= 900;
  }).slice(0, 10);
  const result = { name, source: 'Open Food Facts', samples: usable.length };
  for (const [out, field] of Object.entries(FIELDS)) {
    result[out] = median(usable.map((h) => h.nutriments?.[field]));
  }
  result.confidence =
    usable.length >= 5 ? 'high' : usable.length >= 2 ? 'medium' : usable.length === 1 ? 'low' : 'none';
  result.products = usable.slice(0, 3).map((h) => ({
    name: h.product_name || h.code,
    url: `https://world.openfoodfacts.org/product/${h.code}`,
  }));
  result.search_url = `https://world.openfoodfacts.org/cgi/search.pl?search_terms=${encodeURIComponent(name)}`;
  return result;
}

async function lookupOne(rawName) {
  const name = rawName.trim().toLowerCase();
  const cached = cacheGet('off', name, TTL_DAYS);
  if (cached) return { ...cached, cached: true };
  const url = `${SEARCH}?q=${encodeURIComponent(name)}&page_size=20&fields=code,product_name,nutriments`;
  const json = await throttle(() => fetchJson(url));
  const result = aggregateHits(name, json.hits || []);
  if (result.samples > 0) cacheSet('off', name, result);
  return result;
}

export async function getIngredientNutrition(names) {
  const out = [];
  for (const n of names) {
    try {
      out.push(await lookupOne(n));
    } catch (err) {
      out.push({ name: n, error: String(err.message || err), confidence: 'none' });
    }
  }
  return out;
}
