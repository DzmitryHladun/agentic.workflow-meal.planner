// Shared HTTP + disk cache helpers for the meal-data MCP server.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const CACHE_DIR = resolve(HERE, '../../../.cache/meal-data');

export const USER_AGENT =
  process.env.OFF_USER_AGENT || 'claude-learning-meal-planner/1.0 (education project)';

const DAY_MS = 24 * 60 * 60 * 1000;

function cachePath(namespace, key) {
  const hash = createHash('sha256').update(key).digest('hex').slice(0, 32);
  return join(CACHE_DIR, namespace, `${hash}.json`);
}

export function cacheGet(namespace, key, ttlDays) {
  const file = cachePath(namespace, key);
  if (!existsSync(file)) return undefined;
  try {
    const entry = JSON.parse(readFileSync(file, 'utf8'));
    if (Date.now() - entry.storedAt > ttlDays * DAY_MS) return undefined;
    return entry.value;
  } catch {
    return undefined;
  }
}

export function cacheSet(namespace, key, value) {
  const file = cachePath(namespace, key);
  try {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ key, storedAt: Date.now(), value }));
  } catch {
    // Cache is best-effort; never fail a tool call because of it.
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** GET a JSON document with timeout and simple retry on 429/5xx/network errors. */
export async function fetchJson(url, { retries = 2, timeoutMs = 20000 } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.ok) return await res.json();
      lastError = new Error(`HTTP ${res.status} for ${url}`);
      if (res.status !== 429 && res.status < 500) break;
    } catch (err) {
      lastError = err;
    }
    await sleep(1000 * (attempt + 1));
  }
  throw lastError;
}

/** Serializes calls so consecutive requests are at least `minIntervalMs` apart. */
export function createThrottle(minIntervalMs) {
  let chain = Promise.resolve();
  let last = 0;
  return (fn) => {
    const run = chain.then(async () => {
      const wait = last + minIntervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      return fn();
    });
    chain = run.catch(() => {});
    return run;
  };
}
