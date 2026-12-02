#!/usr/bin/env node
// meal-data MCP server (stdio). External data for the Meal & Grocery Planner:
//   TheMealDB (recipes), Open Food Facts (nutrition) plus deterministic
//   energy-needs and allergen/diet screening tools.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { searchRecipes, getRecipe, listFacets } from './lib/mealdb.mjs';
import { getIngredientNutrition } from './lib/openfoodfacts.mjs';
import { calculateEnergyNeeds } from './lib/energy.mjs';
import { checkAllergens } from './lib/allergens.mjs';

const server = new McpServer({ name: 'meal-data', version: '1.0.0' });

const ok = (data) => ({ content: [{ type: 'text', text: JSON.stringify(data, null, 2) }] });
const fail = (err) => ({ isError: true, content: [{ type: 'text', text: `Error: ${err.message || err}` }] });
const wrap = (fn) => async (args) => {
  try {
    return ok(await fn(args));
  } catch (err) {
    return fail(err);
  }
};

server.registerTool(
  'search_recipes',
  {
    title: 'Search recipes (TheMealDB)',
    description:
      'Search TheMealDB recipes by name (query) and/or filter by category (e.g. Vegetarian, Seafood, Chicken, Pasta, Breakfast, Vegan), ' +
      'area/cuisine (e.g. Italian, Greek, Moroccan, Turkish) or main ingredient (e.g. chickpeas, salmon). Multiple filters are intersected. ' +
      'Returns id, name and page_url; call get_recipe for ingredients. Use list_facets for valid categories/areas.',
    inputSchema: {
      query: z.string().optional().describe('Recipe name search, e.g. "moussaka"'),
      category: z.string().optional(),
      area: z.string().optional(),
      ingredient: z.string().optional(),
      limit: z.number().int().min(1).max(100).optional().describe('Default 25'),
    },
  },
  wrap((a) => searchRecipes(a)),
);

server.registerTool(
  'get_recipe',
  {
    title: 'Get recipe details (TheMealDB)',
    description:
      'Full recipe by TheMealDB id: normalized ingredients with measures, instructions, original source_url and the TheMealDB page_url.',
    inputSchema: { id: z.string().describe('TheMealDB idMeal, e.g. "52772"') },
  },
  wrap(({ id }) => getRecipe(id)),
);

server.registerTool(
  'list_facets',
  {
    title: 'List recipe categories and areas (TheMealDB)',
    description: 'Valid category and area (cuisine) values for search_recipes.',
    inputSchema: {},
  },
  wrap(() => listFacets()),
);

server.registerTool(
  'get_ingredient_nutrition',
  {
    title: 'Ingredient nutrition per 100 g (Open Food Facts)',
    description:
      'Median per-100 g nutrition (kcal, protein, fat, carbs, sugars, fiber, salt) for each ingredient name, aggregated over matching ' +
      'Open Food Facts products, with sample count, confidence and product links. Use English generic names ("rolled oats", "chickpeas, canned"). ' +
      'Requests are throttled (~1/s) and cached; send at most 25 names per call.',
    inputSchema: { names: z.array(z.string().min(1)).min(1).max(25) },
  },
  wrap(({ names }) => getIngredientNutrition(names)),
);

server.registerTool(
  'calculate_energy_needs',
  {
    title: 'Daily energy and macro targets',
    description:
      'Deterministic daily energy target for one person: Mifflin-St Jeor (adults) or Schofield/WHO (children 2-17) times activity factor, ' +
      'with goal adjustment (adults only) and macro split (protein 15% energy or protein_g_per_kg, fat 30%, rest carbs). ' +
      'Missing weight/height fall back to documented reference values (listed in assumptions).',
    inputSchema: {
      sex: z.enum(['male', 'female']),
      age: z.number().min(2).max(110),
      weight_kg: z.number().positive().optional(),
      height_cm: z.number().positive().optional(),
      activity: z.enum(['sedentary', 'light', 'moderate', 'active', 'very_active']).optional(),
      goal: z.enum(['maintain', 'lose', 'gain']).optional(),
      protein_g_per_kg: z.number().positive().max(3).optional(),
    },
  },
  wrap((a) => calculateEnergyNeeds(a)),
);

server.registerTool(
  'check_allergens',
  {
    title: 'Allergen and diet screen',
    description:
      'Deterministic keyword screen of ingredient names against EU-14 allergen groups (gluten, crustaceans, eggs, fish, peanuts, soy, milk, ' +
      'tree_nuts, celery, mustard, sesame, sulphites, lupin, molluscs; aliases like "nuts", "dairy", "shellfish" accepted) and diets ' +
      '(vegetarian, pescatarian, vegan, no_pork, halal). Returns safe=false with findings when anything matches.',
    inputSchema: {
      ingredients: z.array(z.string()).min(1),
      allergens: z.array(z.string()).optional(),
      diets: z.array(z.string()).optional(),
    },
  },
  wrap((a) => checkAllergens(a)),
);

await server.connect(new StdioServerTransport());
