#!/usr/bin/env node
// Deterministic structural + citation check for workflow artifacts.
//   node check-artifact.mjs <file> [<file>...]
// Prints one JSON result per file and exits 1 if any file has errors.
// Rules come from ../references/artifact-schemas.md (parsed, not duplicated here).
import { existsSync, readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCHEMA_FILE = join(HERE, '..', 'references', 'artifact-schemas.md');

/** Parses the "### <file>" blocks of artifact-schemas.md into rule objects. */
export function loadSchemas(text = readFileSync(SCHEMA_FILE, 'utf8')) {
  const schemas = {};
  let current = null;
  for (const line of text.split(/\r?\n/)) {
    const head = line.match(/^### (\S+\.(?:md|html))\s*$/);
    if (head) {
      current = { file: head[1], must_match: [], sections: [], html_sections: [], sources: 'required', kind: 'md' };
      schemas[head[1]] = current;
      continue;
    }
    if (!current) continue;
    const bullet = line.match(/^- (\w+): (.+)$/);
    if (!bullet) continue;
    const [, key, raw] = bullet;
    const value = raw.trim();
    if (key === 'sections' || key === 'html_sections') current[key] = value.split('|').map((s) => s.trim()).filter(Boolean);
    else if (key === 'must_match') current.must_match.push(value.replace(/^`|`$/g, ''));
    else current[key] = value;
  }
  return schemas;
}

/** Minimal YAML front-matter parser (scalars + inline/flow or dash lists). */
export function parseFrontMatter(text) {
  const m = text.match(/^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return null;
  const data = {};
  let listKey = null;
  for (const line of m[1].split(/\r?\n/)) {
    const clean = line.replace(/\s+#.*$/, '');
    const item = clean.match(/^\s*-\s+(.+)$/);
    if (item && listKey) {
      data[listKey].push(item[1].trim());
      continue;
    }
    const kv = clean.match(/^([A-Za-z_]+):\s*(.*)$/);
    if (!kv) continue;
    const [, key, value] = kv;
    if (value === '') {
      data[key] = [];
      listKey = key;
    } else if (value.startsWith('[')) {
      data[key] = value.replace(/^\[|\]$/g, '').split(',').map((s) => s.trim()).filter(Boolean);
      listKey = null;
    } else {
      data[key] = value.replace(/^["']|["']$/g, '');
      listKey = null;
    }
  }
  return { data, body: text.slice(m[0].length) };
}

const PLACEHOLDER = /\bTODO\b|\bTBD\b|lorem ipsum|\{\{[^}]*\}\}|\[insert[^\]]*\]/i;
const URL_RE = /https?:\/\/[^\s)\]>"'|]+/g;

function sectionBody(body, name, all) {
  const start = body.search(new RegExp(`^## ${name.replace(/[.*+?^${}()|[\]\\&]/g, '\\$&')}\\s*$`, 'm'));
  if (start < 0) return '';
  const rest = body.slice(start).split(/\r?\n/).slice(1).join('\n');
  const next = rest.search(/^## /m);
  return next < 0 ? rest : rest.slice(0, next);
}

function checkMarkdown(file, text, schema) {
  const errors = [];
  const warnings = [];
  const fm = parseFrontMatter(text);
  const stem = basename(file).replace(/\.md$/, '');
  const runDir = resolve(dirname(file), '..');
  const runId = basename(runDir);

  if (!fm) {
    errors.push('missing YAML front matter (--- ... ---) at top of file');
    return { errors, warnings };
  }
  const d = fm.data;
  for (const key of ['artifact', 'run_id', 'owner', 'version', 'depends_on', 'status']) {
    if (d[key] === undefined) errors.push(`front matter: missing "${key}"`);
  }
  if (d.artifact && d.artifact !== stem) errors.push(`front matter: artifact "${d.artifact}" != file name "${stem}"`);
  if (d.owner && schema.owner && d.owner !== schema.owner) errors.push(`front matter: owner "${d.owner}" != expected "${schema.owner}"`);
  if (d.run_id && d.run_id !== runId) errors.push(`front matter: run_id "${d.run_id}" != run directory "${runId}"`);
  if (d.version !== undefined && !/^[1-9]\d*$/.test(String(d.version))) errors.push('front matter: version must be a positive integer');
  if (d.status && !['draft', 'final'].includes(d.status)) errors.push('front matter: status must be draft or final');

  // Inputs must be the CURRENT versions of upstream artifacts.
  for (const dep of Array.isArray(d.depends_on) ? d.depends_on : []) {
    const m = dep.match(/^([0-9]{2}-[a-z0-9-]+)@(\d+)$/);
    if (!m) {
      errors.push(`front matter: depends_on entry "${dep}" must look like 05-menu@2`);
      continue;
    }
    const depFile = join(dirname(file), `${m[1]}.md`);
    if (!existsSync(depFile)) {
      errors.push(`depends_on: ${m[1]} does not exist in this run`);
      continue;
    }
    const current = parseFrontMatter(readFileSync(depFile, 'utf8'))?.data?.version;
    if (String(current) !== m[2]) errors.push(`depends_on: built from ${m[1]}@${m[2]} but current version is ${current} (stale input)`);
  }

  const body = fm.body;
  if (!/^# \S/m.test(body)) errors.push('missing "# Title" heading');

  // Required sections, in order.
  const headings = [...body.matchAll(/^## (.+?)\s*$/gm)].map((h) => h[1]);
  let cursor = -1;
  for (const s of schema.sections) {
    const idx = headings.indexOf(s);
    if (idx < 0) errors.push(`missing section "## ${s}"`);
    else if (idx < cursor) errors.push(`section "## ${s}" is out of order`);
    else cursor = idx;
    if (idx >= 0 && !sectionBody(body, s).trim()) errors.push(`section "## ${s}" is empty`);
  }

  for (const re of schema.must_match) {
    if (!new RegExp(re, 'm').test(body)) errors.push(`required content pattern not found: /${re}/`);
  }

  const sources = sectionBody(body, 'Sources');
  const urls = sources.match(URL_RE) || [];
  if (schema.sources === 'required' && urls.length === 0) errors.push('## Sources must contain at least one http(s) link');
  for (const u of body.match(URL_RE) || []) {
    try {
      new URL(u);
    } catch {
      errors.push(`malformed URL: ${u}`);
    }
  }
  const ph = body.match(PLACEHOLDER);
  if (ph) errors.push(`placeholder text found: "${ph[0]}"`);
  if (d.status === 'draft') warnings.push('status is draft');
  return { errors, warnings, meta: { version: Number(d.version), sources: urls.length } };
}

function checkHtml(file, text, schema) {
  const errors = [];
  if (!/^\s*<!doctype html>/i.test(text)) errors.push('missing <!doctype html>');
  if (!/<title>[^<]+<\/title>/i.test(text)) errors.push('missing <title>');
  for (const id of schema.html_sections) {
    if (!new RegExp(`<section[^>]*\\bid="${id}"`, 'i').test(text)) errors.push(`missing <section id="${id}">`);
  }
  const leak = text.match(/\b\d{2}-[a-z-]+\.md\b|state\.json|approval\.json|events\.jsonl/);
  if (leak) errors.push(`internal workflow file name leaked into user-facing HTML: "${leak[0]}"`);
  const ph = text.match(PLACEHOLDER);
  if (ph) errors.push(`placeholder text found: "${ph[0]}"`);
  if (/<script[^>]+src=/i.test(text)) errors.push('external <script src> not allowed (page must be standalone)');
  const links = (text.match(/href="https?:\/\/[^"]+"/g) || []).length;
  if (links === 0) errors.push('no source links in HTML');
  return { errors, warnings: [], meta: { links } };
}

export function checkFile(file, schemas = loadSchemas()) {
  const abs = resolve(file);
  const name = basename(abs);
  const schema = schemas[name];
  if (!existsSync(abs)) return { file, ok: false, errors: ['file does not exist'], warnings: [] };
  if (!schema) return { file, ok: false, errors: [`no schema for "${name}" in artifact-schemas.md`], warnings: [] };
  const text = readFileSync(abs, 'utf8');
  const r = schema.kind === 'html' ? checkHtml(abs, text, schema) : checkMarkdown(abs, text, schema);
  return { file, ok: r.errors.length === 0, errors: r.errors, warnings: r.warnings, ...(r.meta ? { meta: r.meta } : {}) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = process.argv.slice(2);
  if (files.length === 0) {
    process.stderr.write('usage: check-artifact.mjs <file> [<file>...]\n');
    process.exit(1);
  }
  const schemas = loadSchemas();
  const results = files.map((f) => checkFile(f, schemas));
  process.stdout.write(`${JSON.stringify(results.length === 1 ? results[0] : results, null, 2)}\n`);
  process.exit(results.every((r) => r.ok) ? 0 : 1);
}
