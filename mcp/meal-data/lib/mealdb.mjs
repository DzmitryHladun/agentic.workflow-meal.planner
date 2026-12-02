// TheMealDB client (https://www.themealdb.com/api.php). The public test key "1"
// is free for development and education; MEALDB_API_KEY overrides it.
import { cacheGet, cacheSet, fetchJson } from './http.mjs';

const KEY = process.env.MEALDB_API_KEY || '1';
const BASE = `https://www.themealdb.com/api/json/v1/${KEY}`;
const TTL_DAYS = 7;

export const pageUrl = (id) => `https://www.themealdb.com/meal/${id}`;

async function get(path) {
  const url = `${BASE}/${path}`;
  const cacheKey = url.replace(`/v1/${KEY}/`, '/v1/KEY/');
  const cached = cacheGet('mealdb', cacheKey, TTL_DAYS);
  if (cached) return cached;
  const json = await fetchJson(url);
  cacheSet('mealdb', cacheKey, json);
  return json;
}

function summary(meal) {
  return {
    id: meal.idMeal,
    name: meal.strMeal,
    category: meal.strCategory ?? undefined,
    area: meal.strArea ?? undefined,
    page_url: pageUrl(meal.idMeal),
  };
}

/** Normalizes a full TheMealDB record into a compact recipe object. */
export function normalizeMeal(meal) {
  const ingredients = [];
  for (let i = 1; i <= 20; i++) {
    const name = (meal[`strIngredient${i}`] || '').trim();
    if (!name) continue;
    ingredients.push({ name, measure: (meal[`strMeasure${i}`] || '').trim() });
  }
  return {
    ...summary(meal),
    tags: meal.strTags ? meal.strTags.split(',').map((t) => t.trim()).filter(Boolean) : [],
    ingredients,
    instructions: (meal.strInstructions || '').replace(/\r\n/g, '\n').trim(),
    source_url: meal.strSource || null,
    youtube_url: meal.strYoutube || null,
    image_url: meal.strMealThumb || null,
  };
}

const enc = encodeURIComponent;
const toKey = (s) => s.trim().replace(/\s+/g, '_');

/**
 * Search recipes. `query` does a name search; category/area/ingredient filters
 * are intersected when several are given (TheMealDB filters one at a time).
 */
export async function searchRecipes({ query, category, area, ingredient, limit = 25 }) {
  const lists = [];
  if (query) lists.push(((await get(`search.php?s=${enc(query)}`)).meals || []).map(summary));
  if (category) lists.push(((await get(`filter.php?c=${enc(toKey(category))}`)).meals || []).map(summary));
  if (area) lists.push(((await get(`filter.php?a=${enc(toKey(area))}`)).meals || []).map(summary));
  if (ingredient) lists.push(((await get(`filter.php?i=${enc(toKey(ingredient))}`)).meals || []).map(summary));
  if (lists.length === 0) throw new Error('Provide at least one of: query, category, area, ingredient.');

  let result = lists[0];
  for (const other of lists.slice(1)) {
    const ids = new Set(other.map((m) => m.id));
    result = result.filter((m) => ids.has(m.id));
  }
  // Merge category/area info from whichever list carried it.
  const byId = new Map();
  for (const list of lists) for (const m of list) byId.set(m.id, { ...byId.get(m.id), ...m });
  return result.slice(0, limit).map((m) => ({ ...m, ...byId.get(m.id) }));
}

export async function getRecipe(id) {
  const json = await get(`lookup.php?i=${enc(String(id))}`);
  const meal = json.meals?.[0];
  if (!meal) throw new Error(`No recipe with id ${id}`);
  return normalizeMeal(meal);
}

export async function listFacets() {
  const [c, a] = await Promise.all([get('list.php?c=list'), get('list.php?a=list')]);
  return {
    categories: (c.meals || []).map((m) => m.strCategory),
    areas: (a.meals || []).map((m) => m.strArea),
  };
}
