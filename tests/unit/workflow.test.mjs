// Offline tests for state.mjs, the hooks and check-artifact.mjs.
// Each test works in a temporary project root (MEAL_PLANNER_ROOT) with a copy of workflow/dag.json.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const STATE = join(REPO, '.claude/skills/workflow-state/scripts/state.mjs');
const CHECK = join(REPO, '.claude/skills/artifact-validator/scripts/check-artifact.mjs');
const HOOK = (name) => join(REPO, '.claude/hooks', `${name}.mjs`);
const ARTIFACTS = {
  'requirements-formalizer': 'artifacts/01-requirements.md',
  'nutrition-target-calculator': 'artifacts/02-nutrition-targets.md',
  'recipe-researcher': 'artifacts/03-recipes.md',
  'recipe-nutrition-analyst': 'artifacts/04-recipe-nutrition.md',
  'menu-composer': 'artifacts/05-menu.md',
  'grocery-list-builder': 'artifacts/06-grocery-list.md',
  'prep-scheduler': 'artifacts/07-prep-schedule.md',
  'diet-compliance-reviewer': 'artifacts/08-diet-compliance.md',
  'budget-aggregator': 'artifacts/09-budget.md',
  validator: 'artifacts/10-validation-report.md',
  'weekly-plan-builder': 'artifacts/11-weekly-plan.md',
  'html-builder': 'output/meal-plan.html',
};

let root;
let env;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'meal-wf-'));
  mkdirSync(join(root, 'workflow'));
  cpSync(join(REPO, 'workflow/dag.json'), join(root, 'workflow/dag.json'));
  env = { ...process.env, MEAL_PLANNER_ROOT: root };
});

function state(...args) {
  const r = spawnSync(process.execPath, [STATE, ...args], { env, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`state ${args.join(' ')} failed: ${r.stderr}`);
  return args[0] === 'status' ? r.stdout : JSON.parse(r.stdout);
}
const stateFails = (...args) => spawnSync(process.execPath, [STATE, ...args], { env, encoding: 'utf8' });
function hook(name, payload) {
  return spawnSync(process.execPath, [HOOK(name)], { env, input: JSON.stringify({ cwd: root, ...payload }), encoding: 'utf8' });
}
/** PreToolUse guards deny via JSON permissionDecision (exit code 0). */
const denied = (r) => r.status === 0 && /"permissionDecision":"deny"/.test(r.stdout);
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

/** Simulates an agent writing its artifact (file + PostToolUse hook). */
function produce(runId, node, content = `---\nartifact: x\nversion: 1\n---\n# ${node}\n`) {
  const abs = join(root, 'runs', runId, ARTIFACTS[node]);
  writeFileSync(abs, content);
  const r = hook('post-write-state', { hook_event_name: 'PostToolUse', tool_name: 'Write', tool_input: { file_path: abs }, agent_type: node });
  assert.equal(r.status, 0, r.stderr);
  return abs;
}
function complete(runId, node, content) {
  state('start', node);
  produce(runId, node, content);
  return state('done', node);
}
function runToValidator() {
  const { run_id: id } = state('init', 'Week of meals for 2 adults, nut allergy', '--id', 'test-run');
  complete(id, 'requirements-formalizer');
  state('plan', '--flags', 'calorie_targets');
  for (const n of ['nutrition-target-calculator', 'recipe-researcher', 'recipe-nutrition-analyst', 'menu-composer',
    'grocery-list-builder', 'prep-scheduler', 'budget-aggregator', 'validator']) {
    complete(id, n);
  }
  return id;
}

test('init -> requirements first, then plan gates conditional nodes and parallel group', () => {
  const { run_id: id } = state('init', 'Plan meals for a family', '--id', 'r1');
  assert.equal(readFileSync(join(root, 'runs/current-run'), 'utf8').trim(), 'r1');
  assert.deepEqual(state('next').ready.map((r) => r.id), ['requirements-formalizer']);
  complete(id, 'requirements-formalizer');
  assert.match(state('next').waiting, /^plan/);
  const plan = state('plan', '--flags', 'calorie_targets');
  assert.ok(plan.skipped_nodes.includes('diet-compliance-reviewer'));
  assert.ok(!plan.active_gates.includes('G9'));
  assert.ok(plan.active_gates.includes('G3'));
  const next = state('next');
  assert.deepEqual(next.ready.map((r) => r.id), ['nutrition-target-calculator', 'recipe-researcher']);
  assert.deepEqual(next.ready[0].inputs, ['runs/r1/artifacts/01-requirements.md']);
});

test('medical_diet flag activates diet-compliance-reviewer in the parallel group after menu', () => {
  const { run_id: id } = state('init', 'Diabetic adult', '--id', 'r2');
  complete(id, 'requirements-formalizer');
  const plan = state('plan', '--flags', 'medical_diet,calorie_targets');
  assert.ok(plan.active_nodes.includes('diet-compliance-reviewer'));
  assert.ok(plan.active_gates.includes('G9'));
  for (const n of ['nutrition-target-calculator', 'recipe-researcher', 'recipe-nutrition-analyst', 'menu-composer']) complete(id, n);
  assert.deepEqual(state('next').ready.map((r) => r.id), ['grocery-list-builder', 'prep-scheduler', 'diet-compliance-reviewer']);
});

test('post-write hook marks node written; done records sha; cannot complete with unmet deps', () => {
  const { run_id: id } = state('init', 'x', '--id', 'r3');
  state('start', 'requirements-formalizer');
  produce(id, 'requirements-formalizer', '---\nartifact: 01-requirements\nversion: 1\n---\n# R\n');
  let s = readJson(join(root, 'runs', id, 'state.json'));
  assert.equal(s.nodes['requirements-formalizer'].status, 'written');
  assert.equal(s.nodes['requirements-formalizer'].last_write.version, 1);
  assert.equal(state('next').needs_check[0].id, 'requirements-formalizer');
  state('done', 'requirements-formalizer');
  s = readJson(join(root, 'runs', id, 'state.json'));
  assert.equal(s.nodes['requirements-formalizer'].status, 'done');
  assert.match(s.nodes['requirements-formalizer'].sha256, /^[0-9a-f]{64}$/);
  writeFileSync(join(root, 'runs', id, ARTIFACTS['menu-composer']), 'x');
  assert.equal(stateFails('done', 'menu-composer').status, 1);
  const events = readFileSync(join(root, 'runs', id, 'events.jsonl'), 'utf8');
  assert.match(events, /artifact_written/);
});

test('gate FAIL invalidates only owners + downstream; repeat failure escalates; retry limit blocks', () => {
  const id = runToValidator();
  const r1 = state('gate-result', 'FAIL', '--failed', 'G4');
  assert.deepEqual(r1.targets, ['grocery-list-builder']);
  assert.deepEqual(r1.affected.sort(), ['budget-aggregator', 'grocery-list-builder', 'html-builder', 'validator', 'weekly-plan-builder'].sort());
  const s = readJson(join(root, 'runs', id, 'state.json'));
  assert.equal(s.nodes['menu-composer'].status, 'done', 'unaffected work is preserved');
  assert.equal(s.nodes['prep-scheduler'].status, 'done');
  const next = state('next');
  assert.deepEqual(next.ready.map((r) => r.id), ['grocery-list-builder']);
  assert.match(next.ready[0].retry_context, /G4/);

  // Retry 1 -> fails again on G4: escalation adds menu-composer.
  for (const n of ['grocery-list-builder', 'budget-aggregator', 'validator']) complete(id, n);
  const r2 = state('gate-result', 'FAIL', '--failed', 'G4');
  assert.deepEqual(r2.targets.sort(), ['grocery-list-builder', 'menu-composer']);
  assert.equal(r2.retry, 2);

  // Retry 2 & 3 then the 4th failure blocks.
  for (const n of ['menu-composer', 'grocery-list-builder', 'prep-scheduler', 'budget-aggregator', 'validator']) complete(id, n);
  assert.equal(state('gate-result', 'FAIL', '--failed', 'G3').retry, 3);
  for (const n of ['menu-composer', 'grocery-list-builder', 'prep-scheduler', 'budget-aggregator', 'validator']) complete(id, n);
  const r4 = state('gate-result', 'FAIL', '--failed', 'G3');
  assert.equal(r4.blocked, true);
  assert.equal(r4.status, 'blocked');
  const n4 = state('next');
  assert.equal(n4.ready.length, 0);
  assert.match(n4.waiting, /^blocked/);

  // Human raises the budget: unblock, then re-run from the requirements.
  assert.equal(stateFails('unblock').status, 1, 'unblock needs a reason');
  state('unblock', '--reason', 'user raised budget to EUR 150');
  state('invalidate', 'requirements-formalizer', '--reason', 'budget changed');
  assert.deepEqual(state('next').ready.map((r) => r.id), ['requirements-formalizer']);
});

test('G8 requires --also with the responsible agent; inactive gates are rejected', () => {
  runToValidator();
  assert.equal(stateFails('gate-result', 'FAIL', '--failed', 'G8').status, 1);
  assert.equal(stateFails('gate-result', 'FAIL', '--failed', 'G9').status, 1, 'G9 inactive without medical_diet');
  const r = state('gate-result', 'FAIL', '--failed', 'G8', '--also', 'recipe-researcher');
  assert.deepEqual(r.targets, ['recipe-researcher']);
  assert.ok(r.affected.includes('menu-composer'));
});

test('approval: HTML blocked until APPROVE; hash pinning; forged approval blocked; REJECT -> revise', () => {
  const id = runToValidator();
  state('gate-result', 'PASS');
  assert.deepEqual(state('next').ready.map((r) => r.id), ['weekly-plan-builder']);
  const plan = (() => { complete(id, 'weekly-plan-builder', '---\nversion: 1\n---\n# Plan v1\n'); return join(root, 'runs', id, ARTIFACTS['weekly-plan-builder']); })();
  assert.match(state('next').waiting, /^approval/);

  const html = join(root, 'runs', id, 'output/meal-plan.html');
  const writeHtml = (agent = 'html-builder') => hook('approval-gate-guard', { tool_name: 'Write', tool_input: { file_path: html, content: '<html>' }, agent_type: agent });
  assert.ok(denied(writeHtml()), 'blocked before approval');

  // Model tries to forge approval.json -> blocked (file tool and shell).
  const forged = hook('approval-gate-guard', { tool_name: 'Write', tool_input: { file_path: join(root, 'runs', id, 'approval.json') } });
  assert.ok(denied(forged));
  const shellForge = hook('approval-gate-guard', { tool_name: 'Bash', tool_input: { command: `echo '{"status":"approved"}' > runs/${id}/approval.json` } });
  assert.ok(denied(shellForge));
  assert.ok(!denied(hook('approval-gate-guard', { tool_name: 'Bash', tool_input: { command: `cat runs/${id}/approval.json` } })));

  // Human rejects.
  const rej = hook('approval-recorder', { hook_event_name: 'UserPromptSubmit', prompt: `REJECT ${id}: more fish, fewer eggs` });
  assert.equal(rej.status, 0);
  assert.match(JSON.parse(rej.stdout).hookSpecificOutput.additionalContext, /REJECTED/);
  assert.equal(readJson(join(root, 'runs', id, 'approval.json')).status, 'rejected');
  assert.match(state('next').waiting, /^revise/);
  const rev = state('revise', '--agents', 'menu-composer');
  assert.ok(rev.affected.includes('weekly-plan-builder'));
  assert.ok(denied(writeHtml()));

  // Rebuild and approve round 2.
  for (const n of ['menu-composer', 'grocery-list-builder', 'prep-scheduler', 'budget-aggregator', 'validator']) complete(id, n);
  state('gate-result', 'PASS');
  complete(id, 'weekly-plan-builder', '---\nversion: 2\n---\n# Plan v2\n');
  const ok = hook('approval-recorder', { hook_event_name: 'UserPromptSubmit', prompt: `APPROVE ${id}` });
  assert.match(JSON.parse(ok.stdout).hookSpecificOutput.additionalContext, /APPROVED/);
  const appr = readJson(join(root, 'runs', id, 'approval.json'));
  assert.equal(appr.round, 2);
  assert.ok(!denied(writeHtml()), 'allowed after approval');
  assert.deepEqual(state('next').ready.map((r) => r.id), ['html-builder']);

  // Plan edited after approval -> approval no longer valid.
  writeFileSync(plan, '---\nversion: 3\n---\n# tampered\n');
  assert.ok(denied(writeHtml()));
  assert.match(writeHtml().stderr, /changed after it was approved/);
});

test('approval-recorder ignores other prompts and unknown runs', () => {
  assert.equal(hook('approval-recorder', { prompt: 'please approve it' }).stdout, '');
  const r = hook('approval-recorder', { prompt: 'APPROVE nope' });
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext, /No run "nope"/);
});

test('artifact ownership: agents write only their own artifact; coordinator writes none', () => {
  state('init', 'x', '--id', 'own');
  const p = (rel) => join(root, 'runs/own', rel);
  const w = (file, agent) => hook('artifact-ownership-guard', { tool_name: 'Write', tool_input: { file_path: file }, ...(agent ? { agent_type: agent } : {}) });
  assert.ok(!denied(w(p('artifacts/05-menu.md'), 'menu-composer')));
  assert.ok(denied(w(p('artifacts/06-grocery-list.md'), 'menu-composer')));
  assert.ok(denied(w(p('artifacts/05-menu.md'))), 'coordinator may not write content');
  assert.ok(!denied(w(p('input.md'))), 'coordinator owns input.md');
  assert.ok(denied(w(p('state.json'))));
  assert.ok(denied(w(p('artifacts/05-menu.md'), 'general-purpose')));
  assert.ok(denied(w(join(root, 'README.md'), 'menu-composer')));
  assert.ok(!denied(w(join(root, 'README.md'))), 'main session unaffected outside runs/');
});

test('guards match paths whose drive-letter case differs from the project dir (Windows)', { skip: process.platform !== 'win32' }, () => {
  state('init', 'x', '--id', 'case');
  const file = join(root, 'runs/case/artifacts/05-menu.md');
  const flipped = (file[0] === file[0].toUpperCase() ? file[0].toLowerCase() : file[0].toUpperCase()) + file.slice(1);
  const r = hook('artifact-ownership-guard', { tool_name: 'Write', tool_input: { file_path: flipped } });
  assert.ok(denied(r), 'coordinator write must be denied regardless of drive-letter case');
});

test('resume: running -> pending, modified done artifact -> stale with downstream cascade', () => {
  const { run_id: id } = state('init', 'x', '--id', 'res');
  complete(id, 'requirements-formalizer');
  state('plan', '--flags', 'calorie_targets');
  complete(id, 'nutrition-target-calculator');
  complete(id, 'recipe-researcher');
  state('start', 'recipe-nutrition-analyst'); // interrupted before writing
  writeFileSync(join(root, 'runs', id, ARTIFACTS['recipe-researcher']), 'tampered');
  const r = state('resume', id);
  assert.deepEqual(r.reset_running, ['recipe-nutrition-analyst']);
  assert.deepEqual(r.stale_modified, ['recipe-researcher']);
  const s = readJson(join(root, 'runs', id, 'state.json'));
  assert.equal(s.nodes['nutrition-target-calculator'].status, 'done', 'completed work preserved');
  assert.equal(s.nodes['recipe-researcher'].status, 'stale');
  assert.deepEqual(r.next.ready.map((x) => x.id), ['recipe-researcher']);
});

test('resume keeps a fully-written artifact of an interrupted node for checking instead of re-running', () => {
  const { run_id: id } = state('init', 'x', '--id', 'res2');
  state('start', 'requirements-formalizer');
  produce(id, 'requirements-formalizer');
  // Simulate crash after write but before `done`: force status back to running.
  const sp = join(root, 'runs', id, 'state.json');
  const s = readJson(sp);
  s.nodes['requirements-formalizer'].status = 'running';
  writeFileSync(sp, JSON.stringify(s));
  const r = state('resume');
  assert.deepEqual(r.awaiting_check, ['requirements-formalizer']);
  assert.equal(r.next.needs_check[0].id, 'requirements-formalizer');
});

test('external-call-log appends MCP calls to the current run', () => {
  state('init', 'x', '--id', 'mcp');
  hook('external-call-log', { tool_name: 'mcp__meal-data__get_recipe', tool_input: { id: '52772' }, agent_type: 'recipe-researcher', duration_ms: 12 });
  const ev = readFileSync(join(root, 'runs/mcp/events.jsonl'), 'utf8').trim().split('\n').map(JSON.parse);
  assert.equal(ev.at(-1).type, 'mcp_call');
  assert.equal(ev.at(-1).by, 'recipe-researcher');
});

// ---------- check-artifact ----------
const check = (file) => {
  const r = spawnSync(process.execPath, [CHECK, file], { encoding: 'utf8' });
  return { code: r.status, ...JSON.parse(r.stdout) };
};

const TARGETS = (version = 1, depVersion = 1) => `---
artifact: 02-nutrition-targets
run_id: chk
owner: nutrition-target-calculator
version: ${version}
depends_on: [01-requirements@${depVersion}]
status: final
---
# Nutrition targets

## Summary
Two adults.

## Targets per person
| Person | kcal/day | Min (-10%) | Max (+10%) | Protein g | Fat g | Carbs g | Fiber g |
|---|---|---|---|---|---|---|---|
| A | 2000 | 1800 | 2200 | 90 | 67 | 255 | 25 |

## Method
Mifflin-St Jeor via meal-data MCP.

## Guideline notes
EFSA reference values.

## Assumptions
Moderate activity.

## Sources
- https://www.efsa.europa.eu/en/topics/topic/dietary-reference-values
`;

test('check-artifact passes a valid artifact and catches stale inputs, missing sections, placeholders', () => {
  const dir = join(root, 'runs/chk/artifacts');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, '01-requirements.md'), '---\nartifact: 01-requirements\nversion: 2\n---\n');
  const f = join(dir, '02-nutrition-targets.md');

  writeFileSync(f, TARGETS(1, 2));
  const ok = check(f);
  assert.equal(ok.code, 0, JSON.stringify(ok.errors));

  writeFileSync(f, TARGETS(1, 1));
  assert.ok(check(f).errors.some((e) => /stale input/.test(e)));

  writeFileSync(f, TARGETS(1, 2).replace('## Method\nMifflin-St Jeor via meal-data MCP.\n', ''));
  assert.ok(check(f).errors.some((e) => /missing section "## Method"/.test(e)));

  writeFileSync(f, TARGETS(1, 2).replace('Two adults.', 'TODO'));
  assert.ok(check(f).errors.some((e) => /placeholder/.test(e)));

  writeFileSync(f, TARGETS(1, 2).replace('- https://www.efsa.europa.eu/en/topics/topic/dietary-reference-values', '- the internet'));
  assert.ok(check(f).errors.some((e) => /Sources must contain/.test(e)));
});

test('check-artifact HTML: sections required, internal file names must not leak', () => {
  const out = join(root, 'runs/chk/output');
  mkdirSync(out, { recursive: true });
  const ids = ['overview', 'weekly-menu', 'daily-plans', 'recipes', 'nutrition', 'shopping-list', 'prep-schedule', 'budget', 'diet-notes', 'sources'];
  const html = `<!doctype html><html><head><title>Meal plan</title></head><body>${ids.map((i) => `<section id="${i}"></section>`).join('')}<a href="https://x.org">x</a></body></html>`;
  const f = join(out, 'meal-plan.html');
  writeFileSync(f, html);
  assert.equal(check(f).code, 0);
  writeFileSync(f, html.replace('</body>', 'see 05-menu.md</body>'));
  assert.ok(check(f).errors.some((e) => /leaked/.test(e)));
  assert.ok(existsSync(f));
});
