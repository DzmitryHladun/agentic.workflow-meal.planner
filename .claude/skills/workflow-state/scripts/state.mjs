#!/usr/bin/env node
// Workflow state CLI for the Meal & Grocery Planner. Output is JSON on stdout
// (except `status`, which prints a table). Exit code 1 on misuse/invalid transitions.
//
//   init "<request>" [--id <run-id>]         create runs/<id>/ and make it current
//   resume [<run-id>]                         recover after interruption; verify artifacts
//   plan --flags medical_diet,calorie_targets activate conditional nodes/gates
//   next                                      ready nodes (run them in parallel), checks pending, waits
//   start <node...>                           mark nodes running
//   done <node>                               artifact verified -> done (records sha256)
//   fail <node> --reason "..."                node failed (blocks run after max attempts)
//   invalidate <node...> --reason "..."       mark nodes + all downstream stale
//   gate-result PASS|FAIL [--failed G1,G4] [--also node,...]   record validator verdict -> targeted retry
//   approval                                  sync + verify approval.json against the weekly plan
//   revise --agents a,b                       apply human rejection feedback (targeted revision)
//   unblock --reason "..."                    clear a blocked run after a human decision (new retry budget)
//   status [<run-id>] | list
// Global option: --run <run-id> (default: runs/current-run)
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  appendEvent, approvalCheck, artifactPath, downstreamOf, invalidateIn, getCurrentRun, isSatisfiedStatus, loadDag, newState,
  nodeById, readApproval, readState, runDir, RUNS_DIR, setCurrentRun, sha256File, statePath, toRepoPath,
  updateState, upstreamOf, writeJsonAtomic,
} from './state-lib.mjs';

// ---------- arg parsing ----------
const argv = process.argv.slice(2);
const cmd = argv.shift();
const opts = {};
const pos = [];
for (let i = 0; i < argv.length; i++) {
  if (argv[i].startsWith('--')) {
    const key = argv[i].slice(2);
    const val = argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : 'true';
    opts[key] = val;
  } else pos.push(argv[i]);
}
const list = (v) => (v && v !== 'true' ? v.split(',').map((s) => s.trim()).filter(Boolean) : []);

const out = (obj) => process.stdout.write(`${JSON.stringify(obj, null, 2)}\n`);
class UsageError extends Error {}
// Throw (not exit) so the state lock in updateState() is always released.
function die(msg) {
  throw new UsageError(msg);
}

function resolveRun(explicit) {
  const id = explicit || opts.run || getCurrentRun();
  if (!id) die('no run specified and no current run (use --run <id> or init)');
  if (!existsSync(statePath(id))) die(`unknown run "${id}"`);
  return id;
}

const dag = loadDag();
const isActive = (state, node) => !node.condition || state.flags.includes(node.condition);
function assertNodes(ids) {
  if (ids.length === 0) die('no node ids given');
  for (const id of ids) if (!nodeById(id)) die(`unknown node "${id}"`);
}

function slugify(text) {
  return text.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}\s-]/gu, '').trim().split(/\s+/)
    .filter((w) => !['a', 'an', 'the', 'of', 'for', 'and', 'with', 'plan', 'please', 'meals', 'meal'].includes(w))
    .slice(0, 5).join('-').replace(/[^a-z0-9-]/g, '').slice(0, 40) || 'run';
}

// ---------- commands ----------
const commands = {
  init() {
    const request = pos.join(' ').trim();
    if (!request) die('init needs the request text');
    const d = new Date();
    const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${String(d.getHours()).padStart(2, '0')}${String(d.getMinutes()).padStart(2, '0')}`;
    const runId = opts.id || `${stamp}-${slugify(request)}`;
    if (existsSync(runDir(runId))) die(`run "${runId}" already exists`);
    mkdirSync(join(runDir(runId), 'artifacts'), { recursive: true });
    mkdirSync(join(runDir(runId), 'output'), { recursive: true });
    writeFileSync(join(runDir(runId), 'input.md'),
      `# Input — ${runId}\n\n## Original request\n\n${request}\n\n## Clarifications\n\n_(none yet)_\n`);
    writeJsonAtomic(statePath(runId), newState(runId, request));
    setCurrentRun(runId);
    appendEvent(runId, { type: 'run_initialized', request });
    out({ run_id: runId, run_dir: toRepoPath(runDir(runId)), status: 'gathering' });
  },

  resume() {
    const runId = resolveRun(pos[0]);
    setCurrentRun(runId);
    const report = { reset_running: [], stale_modified: [], awaiting_check: [] };
    const state = updateState(runId, (s) => {
      for (const node of dag.nodes) {
        const n = s.nodes[node.id];
        if (n.status === 'running') {
          // Interrupted mid-flight: keep the artifact if it was fully written, else re-run.
          const sha = sha256File(artifactPath(runId, node.id));
          n.status = sha && n.last_write?.sha256 === sha ? 'written' : 'pending';
          (n.status === 'written' ? report.awaiting_check : report.reset_running).push(node.id);
        } else if (n.status === 'written') {
          report.awaiting_check.push(node.id);
        } else if (n.status === 'done') {
          const sha = sha256File(artifactPath(runId, node.id));
          if (sha !== n.sha256) report.stale_modified.push(node.id);
        }
      }
      if (report.stale_modified.length) {
        invalidateIn(s, report.stale_modified, 'artifact missing or modified since completion (detected on resume)');
      }
    });
    appendEvent(runId, { type: 'resumed', ...report });
    out({ run_id: runId, status: state.status, ...report, next: computeNext(state) });
  },

  plan() {
    const runId = resolveRun();
    const flags = list(opts.flags);
    for (const f of flags) if (!dag.flags[f]) die(`unknown flag "${f}" (known: ${Object.keys(dag.flags).join(', ')})`);
    const state = updateState(runId, (s) => {
      if (s.nodes['requirements-formalizer'].status !== 'done') die('requirements must be done before planning');
      s.flags = flags;
      for (const node of dag.nodes) {
        const n = s.nodes[node.id];
        if (!isActive(s, node)) n.status = 'skipped';
        else if (n.status === 'skipped') n.status = 'pending';
      }
      s.active_gates = Object.entries(dag.gates).filter(([, g]) => !g.condition || flags.includes(g.condition)).map(([id]) => id);
      s.planned = true;
    });
    const activeNodes = dag.nodes.filter((n) => state.nodes[n.id].status !== 'skipped').map((n) => n.id);
    appendEvent(runId, { type: 'planned', flags, active_nodes: activeNodes, active_gates: state.active_gates });
    out({ run_id: runId, flags, active_nodes: activeNodes, skipped_nodes: dag.nodes.map((n) => n.id).filter((id) => !activeNodes.includes(id)), active_gates: state.active_gates });
  },

  next() {
    const runId = resolveRun();
    out({ run_id: runId, ...computeNext(readState(runId)) });
  },

  start() {
    const runId = resolveRun();
    assertNodes(pos);
    updateState(runId, (s) => {
      for (const id of pos) {
        const n = s.nodes[id];
        if (n.status === 'skipped') die(`node "${id}" is not active in this run`);
        n.status = 'running';
        n.attempts += 1;
        n.started_at = new Date().toISOString();
      }
    });
    appendEvent(runId, { type: 'nodes_started', nodes: pos });
    out({ run_id: runId, started: pos });
  },

  done() {
    const runId = resolveRun();
    const id = pos[0];
    assertNodes([id]);
    const file = artifactPath(runId, id);
    const sha = sha256File(file);
    if (!sha) die(`artifact for "${id}" does not exist: ${toRepoPath(file)}`);
    const state = updateState(runId, (s) => {
      for (const dep of nodeById(id).depends_on) {
        if (!isSatisfiedStatus(s.nodes[dep].status)) die(`cannot complete "${id}": dependency "${dep}" is ${s.nodes[dep].status}`);
      }
      if (id === 'html-builder' && !approvalCheck(runId).valid) die('cannot complete html-builder without a valid approval');
      const n = s.nodes[id];
      Object.assign(n, { status: 'done', sha256: sha, failures: 0, finished_at: new Date().toISOString() });
      n.version = n.last_write?.version ?? n.version;
      if (id === 'validator') s.validation.status = 'pending_verdict';
      if (id === 'weekly-plan-builder') {
        s.approval.round += 1;
        s.approval.status = 'pending';
        s.approval.plan_sha256 = sha;
      }
    });
    appendEvent(runId, { type: 'node_done', node: id, sha256: sha });
    out({ run_id: runId, done: id, sha256: sha, status: state.status });
  },

  fail() {
    const runId = resolveRun();
    const id = pos[0];
    assertNodes([id]);
    const reason = opts.reason || 'unspecified';
    const state = updateState(runId, (s) => {
      const n = s.nodes[id];
      n.status = 'failed';
      n.failures += 1;
      n.last_error = reason;
      if (n.failures >= dag.max_attempts_per_node) {
        s.blocked_reason = `node "${id}" failed ${n.failures} times: ${reason}`;
      }
    });
    appendEvent(runId, { type: 'node_failed', node: id, reason, blocked: !!state.blocked_reason });
    out({ run_id: runId, failed: id, status: state.status, blocked_reason: state.blocked_reason });
  },

  invalidate() {
    const runId = resolveRun();
    assertNodes(pos);
    const reason = opts.reason || 'manual invalidation';
    let affected;
    updateState(runId, (s) => { affected = invalidateIn(s, pos, reason); });
    appendEvent(runId, { type: 'invalidated', targets: pos, affected, reason });
    out({ run_id: runId, targets: pos, affected });
  },

  'gate-result'() {
    const runId = resolveRun();
    const verdict = (pos[0] || '').toUpperCase();
    if (!['PASS', 'FAIL'].includes(verdict)) die('gate-result needs PASS or FAIL');
    const failed = list(opts.failed);
    const also = list(opts.also);
    let result;
    const state = updateState(runId, (s) => {
      if (s.nodes.validator.status !== 'done') die('validator must be done before recording a gate result');
      if (s.validation.status !== 'pending_verdict') die(`verdict already recorded (validation status: ${s.validation.status})`);
      const entry = { at: new Date().toISOString(), verdict, failed, report_sha256: s.nodes.validator.sha256 };
      if (verdict === 'PASS') {
        s.validation.status = 'pass';
        s.validation.history.push(entry);
        result = { verdict };
        return;
      }
      if (failed.length === 0) die('FAIL needs --failed <gate ids>');
      for (const g of failed) {
        if (!dag.gates[g]) die(`unknown gate "${g}"`);
        if (!s.active_gates.includes(g)) die(`gate "${g}" is not active in this run`);
      }
      for (const a of also) if (!nodeById(a)) die(`unknown node "${a}" in --also`);
      if (failed.some((g) => dag.gates[g].owner_from_findings) && also.length === 0) {
        die(`gate(s) ${failed.filter((g) => dag.gates[g].owner_from_findings).join(',')} need --also <responsible node(s)> from the report`);
      }
      s.validation.status = 'fail';
      if (s.validation.retries >= s.validation.max_retries) {
        s.blocked_reason = `quality gates ${failed.join(', ')} still failing after ${s.validation.retries} targeted retries`;
        s.validation.history.push({ ...entry, blocked: true });
        result = { verdict, blocked: true, unresolved: failed, retries: s.validation.retries };
        return;
      }
      const targets = new Set(also);
      for (const g of failed) {
        dag.gates[g].owners.forEach((o) => targets.add(o));
        if ((s.validation.gate_failures[g] || 0) >= 1) dag.gates[g].escalate.forEach((o) => targets.add(o));
        s.validation.gate_failures[g] = (s.validation.gate_failures[g] || 0) + 1;
      }
      const active = [...targets].filter((t) => s.nodes[t].status !== 'skipped');
      s.validation.retries += 1;
      const affected = invalidateIn(s, active, `quality gate(s) ${failed.join(', ')} failed (retry ${s.validation.retries}/${s.validation.max_retries}); see artifacts/10-validation-report.md`);
      s.validation.history.push({ ...entry, retry: s.validation.retries, targets: active, affected });
      result = { verdict, retry: s.validation.retries, max_retries: s.validation.max_retries, targets: active, affected };
    });
    appendEvent(runId, { type: 'gate_result', ...result });
    if (state.blocked_reason) appendEvent(runId, { type: 'blocked', reason: state.blocked_reason });
    out({ run_id: runId, ...result, status: state.status, blocked_reason: state.blocked_reason });
  },

  approval() {
    const runId = resolveRun();
    const check = approvalCheck(runId);
    const approval = readApproval(runId);
    const state = updateState(runId, (s) => {
      if (approval && s.nodes['weekly-plan-builder'].status === 'done' && approval.plan_sha256 === s.nodes['weekly-plan-builder'].sha256) {
        s.approval.status = approval.status;
        if (!s.approval.history.some((h) => h.decided_at === approval.decided_at)) {
          s.approval.history.push({ round: s.approval.round, status: approval.status, feedback: approval.feedback ?? null, decided_at: approval.decided_at });
        }
      }
    });
    out({ run_id: runId, approval, valid_for_render: check.valid, reason: check.reason, status: state.status });
  },

  revise() {
    const runId = resolveRun();
    const agents = list(opts.agents);
    assertNodes(agents);
    const approval = readApproval(runId);
    if (!approval || approval.status !== 'rejected') die('revise requires a recorded rejection (human reply REJECT <run-id>: <feedback>)');
    let affected;
    const state = updateState(runId, (s) => {
      affected = invalidateIn(s, agents, `human feedback (approval round ${s.approval.round}): ${approval.feedback}`);
      // A new approval round gets a fresh retry budget for the quality gates.
      s.validation.retries = 0;
      s.validation.gate_failures = {};
      s.approval.status = 'revising';
    });
    appendEvent(runId, { type: 'revision_started', agents, affected, feedback: approval.feedback });
    out({ run_id: runId, agents, affected, feedback: approval.feedback, status: state.status });
  },

  unblock() {
    const runId = resolveRun();
    const reason = opts.reason;
    if (!reason || reason === 'true') die('unblock needs --reason "<the human decision that resolves the block>"');
    const state = updateState(runId, (s) => {
      if (!s.blocked_reason) die('run is not blocked');
      s.validation.history.push({ at: new Date().toISOString(), unblocked: s.blocked_reason, reason });
      s.blocked_reason = null;
      s.validation.retries = 0;
      s.validation.gate_failures = {};
      for (const n of Object.values(s.nodes)) {
        if (n.status === 'failed') { n.failures = 0; n.status = 'stale'; }
      }
    });
    appendEvent(runId, { type: 'unblocked', reason });
    out({ run_id: runId, status: state.status, next: computeNext(state) });
  },

  status() {
    const runId = resolveRun(pos[0]);
    const s = readState(runId);
    const rows = dag.nodes.map((node) => {
      const n = s.nodes[node.id];
      return `| ${node.id} | ${n.status} | ${n.attempts} | ${node.artifact} |`;
    });
    process.stdout.write([
      `Run: ${runId}   status: ${s.status}${s.blocked_reason ? `   blocked: ${s.blocked_reason}` : ''}`,
      `Flags: ${s.flags.join(', ') || '-'}   Active gates: ${s.active_gates.join(', ') || '-'}`,
      `Validation: ${s.validation.status} (retries ${s.validation.retries}/${s.validation.max_retries})   Approval: ${s.approval.status} (round ${s.approval.round})`,
      '', '| Node | Status | Attempts | Artifact |', '|---|---|---|---|', ...rows, '',
    ].join('\n'));
  },

  list() {
    if (!existsSync(RUNS_DIR)) return out([]);
    const current = getCurrentRun();
    out(readdirSync(RUNS_DIR, { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(statePath(d.name)))
      .map((d) => {
        const s = readState(d.name);
        return { run_id: d.name, status: s.status, updated_at: s.updated_at, current: d.name === current };
      }));
  },
};

/** Pure scheduling decision from a state snapshot. */
function computeNext(s) {
  const runId = s.run_id;
  const result = { status: s.status, ready: [], needs_check: [], in_progress: [], waiting: null };
  if (s.blocked_reason) return { ...result, waiting: `blocked: ${s.blocked_reason}` };

  for (const node of dag.nodes) {
    const n = s.nodes[node.id];
    if (n.status === 'running') result.in_progress.push(node.id);
    if (n.status === 'written') result.needs_check.push({ id: node.id, artifact: toRepoPath(artifactPath(runId, node.id)) });
  }
  for (const node of dag.nodes) {
    const n = s.nodes[node.id];
    if (!['pending', 'stale', 'failed'].includes(n.status)) continue;
    if (node.id !== 'requirements-formalizer' && !s.planned) continue;
    if (!node.depends_on.every((d) => isSatisfiedStatus(s.nodes[d].status))) continue;
    if (node.requires === 'gates_passed' && s.validation.status !== 'pass') continue;
    if (node.requires === 'approval' && !approvalCheck(runId).valid) continue;
    const inputs = upstreamOf(node.id).filter((u) => s.nodes[u].status === 'done').map((u) => toRepoPath(artifactPath(runId, u)));
    const entry = { id: node.id, artifact: toRepoPath(artifactPath(runId, node.id)), inputs };
    if (n.status !== 'pending' && n.invalidated_by.length) {
      entry.retry_context = n.invalidated_by.at(-1).reason;
      entry.previous_version_exists = existsSync(artifactPath(runId, node.id));
    }
    result.ready.push(entry);
  }

  if (result.ready.length || result.needs_check.length || result.in_progress.length) return result;
  if (s.nodes['requirements-formalizer'].status === 'done' && !s.planned) result.waiting = 'plan: run `state.mjs plan --flags ...`';
  else if (s.nodes.validator.status === 'done' && s.validation.status === 'pending_verdict') result.waiting = 'gate-result: record the validator verdict';
  else if (s.status === 'awaiting_approval' || s.status === 'revising' || (s.nodes['weekly-plan-builder'].status === 'done' && !approvalCheck(runId).valid)) {
    const a = readApproval(runId);
    result.waiting = a?.status === 'rejected' && a.plan_sha256 === s.nodes['weekly-plan-builder'].sha256
      ? `revise: human rejected the plan ("${a.feedback}") — run \`state.mjs revise --agents ...\``
      : `approval: human must reply "APPROVE ${runId}" or "REJECT ${runId}: <feedback>"`;
  } else if (s.status === 'done') result.waiting = 'nothing: run complete';
  return result;
}

try {
  if (!commands[cmd]) die(`unknown command "${cmd ?? ''}". Commands: ${Object.keys(commands).join(', ')}`);
  commands[cmd]();
} catch (err) {
  process.stderr.write(`state.mjs: ${err instanceof UsageError ? err.message : err.stack}
`);
  process.exit(1);
}
