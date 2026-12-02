// Shared workflow-state library. Used by the state.mjs CLI and by the hooks.
// All state lives in runs/<run-id>/state.json (+ events.jsonl). Writes are
// lock-protected and atomic (temp file + rename) so parallel subagents' hook
// invocations and the coordinator never corrupt the file.
import { createHash } from 'node:crypto';
import {
  appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
export const ROOT = resolve(process.env.MEAL_PLANNER_ROOT || join(HERE, '..', '..', '..', '..'));
export const RUNS_DIR = join(ROOT, 'runs');
export const DAG_PATH = join(ROOT, 'workflow', 'dag.json');
const CURRENT_RUN = join(RUNS_DIR, 'current-run');

const nowIso = () => new Date().toISOString();
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// ---------- DAG ----------
let dagCache;
export function loadDag() {
  if (!dagCache) dagCache = JSON.parse(readFileSync(DAG_PATH, 'utf8'));
  return dagCache;
}
export const nodeById = (id) => loadDag().nodes.find((n) => n.id === id);

/** All nodes downstream of `ids` (transitive dependents), excluding the ids themselves. */
export function downstreamOf(ids) {
  const dag = loadDag();
  const out = new Set();
  const queue = [...ids];
  while (queue.length) {
    const cur = queue.shift();
    for (const n of dag.nodes) {
      if (n.depends_on.includes(cur) && !out.has(n.id)) {
        out.add(n.id);
        queue.push(n.id);
      }
    }
  }
  for (const id of ids) out.delete(id);
  return [...out];
}

/** All transitive upstream nodes of `id`, in DAG order. */
export function upstreamOf(id) {
  const dag = loadDag();
  const seen = new Set();
  const visit = (x) => {
    for (const d of nodeById(x).depends_on) if (!seen.has(d)) { seen.add(d); visit(d); }
  };
  visit(id);
  return dag.nodes.map((n) => n.id).filter((n) => seen.has(n));
}

// ---------- paths / hashing ----------
export const runDir = (runId) => join(RUNS_DIR, runId);
export const statePath = (runId) => join(runDir(runId), 'state.json');
export const approvalPath = (runId) => join(runDir(runId), 'approval.json');
export const artifactPath = (runId, nodeId) => join(runDir(runId), ...nodeById(nodeId).artifact.split('/'));
export const toRepoPath = (abs) => relative(ROOT, abs).split(sep).join('/');

export function sha256File(file) {
  if (!existsSync(file)) return null;
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

/**
 * Maps an absolute or relative file path to { runId, rel } when it is inside runs/<id>/.
 * `rel` is the path relative to the run dir using forward slashes.
 */
export function locateRunPath(filePath, base = ROOT) {
  if (!filePath) return null;
  const abs = resolve(base, filePath);
  // path.relative is case-insensitive on Windows (drive letters differ in case
  // between CLAUDE_PROJECT_DIR and tool inputs); a different drive yields an absolute path.
  const rel = relative(RUNS_DIR, abs);
  if (!rel || rel.startsWith('..') || isAbsolute(rel)) return null;
  const parts = rel.split(sep);
  if (parts.length < 2) return null;
  return { runId: parts[0], rel: parts.slice(1).join('/') };
}

/** Which DAG node owns a run-relative path (e.g. "artifacts/05-menu.md")? */
export const ownerOfRunPath = (rel) => loadDag().nodes.find((n) => n.artifact === rel)?.id ?? null;

// ---------- current run ----------
export function getCurrentRun() {
  if (!existsSync(CURRENT_RUN)) return null;
  const id = readFileSync(CURRENT_RUN, 'utf8').trim();
  return id && existsSync(statePath(id)) ? id : null;
}
export function setCurrentRun(runId) {
  mkdirSync(RUNS_DIR, { recursive: true });
  writeFileSync(CURRENT_RUN, `${runId}\n`);
}

// ---------- locking + atomic IO ----------
function withLock(runId, fn) {
  const lock = join(runDir(runId), '.state.lock');
  const deadline = Date.now() + 10000;
  for (;;) {
    try {
      mkdirSync(lock);
      break;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      try {
        if (Date.now() - statSync(lock).mtimeMs > 15000) rmSync(lock, { recursive: true, force: true });
      } catch { /* lock vanished */ }
      if (Date.now() > deadline) throw new Error(`Timed out waiting for state lock of run ${runId}`);
      sleepSync(25);
    }
  }
  try {
    return fn();
  } finally {
    rmSync(lock, { recursive: true, force: true });
  }
}

export function writeJsonAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
  for (let i = 0; ; i++) {
    try {
      renameSync(tmp, file);
      return;
    } catch (err) {
      if (i >= 20 || !['EPERM', 'EBUSY', 'EACCES'].includes(err.code)) throw err;
      sleepSync(25);
    }
  }
}

export function readState(runId) {
  const file = statePath(runId);
  if (!existsSync(file)) throw new Error(`No workflow state for run "${runId}" (${toRepoPath(file)})`);
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** Read-modify-write under lock. `fn` mutates (or returns) the state. */
export function updateState(runId, fn) {
  return withLock(runId, () => {
    const state = readState(runId);
    const next = fn(state) || state;
    next.status = deriveStatus(next);
    next.updated_at = nowIso();
    writeJsonAtomic(statePath(runId), next);
    return next;
  });
}

export function appendEvent(runId, event) {
  try {
    appendFileSync(join(runDir(runId), 'events.jsonl'), `${JSON.stringify({ ts: nowIso(), ...event })}\n`);
  } catch { /* events are best-effort */ }
}

// ---------- approval ----------
export function readApproval(runId) {
  const file = approvalPath(runId);
  if (!existsSync(file)) return null;
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

/** Deterministic approval check: approved AND hash matches the current weekly plan. */
export function approvalCheck(runId) {
  const approval = readApproval(runId);
  const planSha = sha256File(artifactPath(runId, 'weekly-plan-builder'));
  if (!planSha) return { valid: false, reason: 'weekly plan does not exist yet' };
  if (!approval) return { valid: false, reason: 'no approval recorded (human must reply APPROVE <run-id>)' };
  if (approval.status !== 'approved') return { valid: false, reason: `latest decision is "${approval.status}"` };
  if (approval.plan_sha256 !== planSha) {
    return { valid: false, reason: 'weekly plan changed after it was approved; re-approval required' };
  }
  return { valid: true, reason: 'approved; plan hash matches', approval };
}

// ---------- status ----------
const isSatisfied = (s) => s === 'done' || s === 'skipped';

export function deriveStatus(state) {
  const n = state.nodes;
  if (state.blocked_reason) return 'blocked';
  if (n['html-builder']?.status === 'done') return 'done';
  if (!isSatisfied(n['requirements-formalizer']?.status)) return 'gathering';
  if (!state.planned) return 'planning';
  if (n['weekly-plan-builder']?.status === 'done') {
    if (state.approval?.status === 'approved') return 'rendering';
    if (state.approval?.status === 'rejected') return 'revising';
    return 'awaiting_approval';
  }
  if (n.validator?.status === 'done') {
    if (state.validation?.status === 'pass') return 'synthesizing';
    return 'validating';
  }
  return 'running';
}

export function newState(runId, request) {
  const dag = loadDag();
  const nodes = {};
  for (const node of dag.nodes) {
    nodes[node.id] = {
      status: 'pending', artifact: node.artifact, attempts: 0, failures: 0,
      sha256: null, version: null, started_at: null, finished_at: null, invalidated_by: [],
    };
  }
  const created = nowIso();
  const state = {
    schema: 1,
    run_id: runId,
    status: 'gathering',
    created_at: created,
    updated_at: created,
    request,
    planned: false,
    flags: [],
    active_gates: [],
    nodes,
    validation: { status: 'not_run', retries: 0, max_retries: dag.max_gate_retries, gate_failures: {}, history: [] },
    approval: { round: 0, status: 'none', plan_sha256: null, history: [] },
    blocked_reason: null,
  };
  state.status = deriveStatus(state);
  return state;
}

/** Mark `ids` and every active downstream node stale. Returns the affected ids. */
export function invalidateIn(state, ids, reason) {
  const affected = [];
  for (const id of [...ids, ...downstreamOf(ids)]) {
    const n = state.nodes[id];
    if (n.status === 'skipped') continue;
    if (ids.includes(id)) n.invalidated_by.push({ reason, at: new Date().toISOString() });
    if (n.status !== 'pending') n.status = 'stale';
    n.failures = 0;
    affected.push(id);
  }
  if (affected.includes('validator')) state.validation.status = 'stale';
  if (affected.includes('weekly-plan-builder') && state.approval.status !== 'rejected') state.approval.status = 'none';
  return affected;
}

export const isSatisfiedStatus = isSatisfied;
