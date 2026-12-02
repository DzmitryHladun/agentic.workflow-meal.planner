// Live smoke test: starts the meal-data MCP server over stdio and calls every tool
// against the real public APIs. Run with `npm run test:live` (needs internet).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const SERVER = fileURLToPath(new URL('../../mcp/meal-data/server.mjs', import.meta.url));
let client;

const call = async (name, args = {}) => {
  const res = await client.callTool({ name, arguments: args });
  assert.ok(!res.isError, `${name} returned error: ${res.content?.[0]?.text}`);
  return JSON.parse(res.content[0].text);
};

before(async () => {
  client = new Client({ name: 'smoke-test', version: '1.0.0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [SERVER], env: { ...process.env } }));
});
after(() => client?.close());

test('lists all tools', async () => {
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((t) => t.name).sort(),
    ['calculate_energy_needs', 'check_allergens', 'get_ingredient_nutrition', 'get_recipe', 'list_facets', 'search_recipes'],
  );
});

test('search_recipes + get_recipe hit TheMealDB', async () => {
  const hits = await call('search_recipes', { category: 'Vegetarian', limit: 5 });
  assert.ok(hits.length > 0);
  const recipe = await call('get_recipe', { id: hits[0].id });
  assert.equal(recipe.id, hits[0].id);
  assert.ok(recipe.ingredients.length > 0);
  assert.match(recipe.page_url, /^https:\/\/www\.themealdb\.com\/meal\//);
});

test('list_facets returns categories and areas', async () => {
  const f = await call('list_facets');
  assert.ok(f.categories.includes('Vegetarian'));
  assert.ok(f.areas.includes('Italian'));
});

test('get_ingredient_nutrition hits Open Food Facts', async () => {
  const [n] = await call('get_ingredient_nutrition', { names: ['chickpeas'] });
  assert.ok(n.samples > 0, JSON.stringify(n));
  assert.ok(n.kcal_100g > 0);
});

test('deterministic tools respond via MCP', async () => {
  const e = await call('calculate_energy_needs', { sex: 'female', age: 35, activity: 'light' });
  assert.ok(e.target_kcal > 1500);
  const a = await call('check_allergens', { ingredients: ['basil pesto'], allergens: ['nuts'] });
  assert.equal(a.safe, false);
});
