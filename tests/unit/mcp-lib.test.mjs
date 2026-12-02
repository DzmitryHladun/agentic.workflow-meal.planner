import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateEnergyNeeds } from '../../mcp/meal-data/lib/energy.mjs';
import { checkAllergens } from '../../mcp/meal-data/lib/allergens.mjs';
import { aggregateHits, median } from '../../mcp/meal-data/lib/openfoodfacts.mjs';
import { normalizeMeal } from '../../mcp/meal-data/lib/mealdb.mjs';

test('Mifflin-St Jeor adult male', () => {
  const r = calculateEnergyNeeds({ sex: 'male', age: 40, weight_kg: 75, height_cm: 176, activity: 'moderate' });
  // BMR = 750 + 1100 - 200 + 5 = 1655; x1.55 = 2565.25 -> 2570
  assert.equal(r.bmr_kcal, 1655);
  assert.equal(r.target_kcal, 2570);
  assert.deepEqual(r.tolerance_kcal, { min: 2313, max: 2827 });
});

test('child uses Schofield and reference weight when missing', () => {
  const r = calculateEnergyNeeds({ sex: 'male', age: 6 });
  assert.match(r.method, /Schofield/);
  assert.equal(r.inputs.weight_kg, 20.5);
  assert.ok(r.target_kcal > 1400 && r.target_kcal < 1700, String(r.target_kcal));
  assert.ok(r.assumptions.length > 0);
});

test('adult goal adjustment applies', () => {
  const m = calculateEnergyNeeds({ sex: 'female', age: 30, activity: 'light' });
  const l = calculateEnergyNeeds({ sex: 'female', age: 30, activity: 'light', goal: 'lose' });
  assert.ok(l.target_kcal < m.target_kcal);
});

test('allergen screen: nuts alias catches pesto and peanuts, not nutmeg/butternut/coconut', () => {
  const r = checkAllergens({
    ingredients: ['basil pesto', 'peanut butter', 'nutmeg', 'butternut squash', 'coconut milk', 'almonds'],
    allergens: ['nuts'],
  });
  const flagged = r.findings.map((f) => f.ingredient);
  assert.deepEqual([...new Set(flagged)].sort(), ['almonds', 'basil pesto', 'peanut butter']);
});

test('allergen screen avoids "bunch" -> "bun" false positive, matches plurals', () => {
  assert.equal(checkAllergens({ ingredients: ['1 bunch parsley'], allergens: ['gluten'] }).safe, true);
  assert.equal(checkAllergens({ ingredients: ['2 eggs'], allergens: ['eggs'] }).safe, false);
  assert.equal(checkAllergens({ ingredients: ['eggplant'], allergens: ['eggs'] }).safe, true);
});

test('milk screen ignores plant milks and nut butters', () => {
  const r = checkAllergens({ ingredients: ['oat milk', 'peanut butter', 'cheddar cheese'], allergens: ['dairy'] });
  assert.deepEqual(r.findings.map((f) => f.ingredient), ['cheddar cheese']);
});

test('diet screen: vegetarian flags chicken stock, not vegetable stock or kidney beans', () => {
  const r = checkAllergens({ ingredients: ['chicken stock', 'vegetable stock', 'kidney beans'], diets: ['vegetarian'] });
  assert.deepEqual(r.findings.map((f) => f.ingredient), ['chicken stock']);
});

test('unknown allergen names are reported, not ignored', () => {
  const r = checkAllergens({ ingredients: ['rice'], allergens: ['kiwi'] });
  assert.deepEqual(r.unknown_allergens, ['kiwi']);
});

test('OFF aggregation uses medians and drops implausible values', () => {
  const hits = [
    { code: '1', product_name: 'a', nutriments: { 'energy-kcal_100g': 100, proteins_100g: 5 } },
    { code: '2', product_name: 'b', nutriments: { 'energy-kcal_100g': 120, proteins_100g: 7 } },
    { code: '3', product_name: 'c', nutriments: { 'energy-kcal_100g': 5000 } },
    { code: '4', product_name: 'd' },
  ];
  const r = aggregateHits('x', hits);
  assert.equal(r.samples, 2);
  assert.equal(r.kcal_100g, 110);
  assert.equal(r.protein_g_100g, 6);
  assert.equal(r.confidence, 'medium');
  assert.equal(median([]), null);
});

test('TheMealDB normalization', () => {
  const r = normalizeMeal({ idMeal: '1', strMeal: 'X', strIngredient1: 'Rice', strMeasure1: '1 cup', strIngredient2: '', strSource: '' });
  assert.deepEqual(r.ingredients, [{ name: 'Rice', measure: '1 cup' }]);
  assert.equal(r.source_url, null);
  assert.equal(r.page_url, 'https://www.themealdb.com/meal/1');
});
