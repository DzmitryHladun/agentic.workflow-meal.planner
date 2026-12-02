#!/usr/bin/env node
// PostToolUse (Write|Edit|MultiEdit|NotebookEdit): persist artifact writes into
// runs/<id>/state.json (sha256, version, writer) and events.jsonl, so an
// interrupted run knows exactly which artifacts were produced.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readInput, targetPath } from './lib/hook-io.mjs';
import {
  appendEvent, downstreamOf, invalidateIn, locateRunPath, ownerOfRunPath, sha256File, statePath, updateState,
} from '../skills/workflow-state/scripts/state-lib.mjs';

const input = readInput();
const path = targetPath(input.tool_input);
const loc = locateRunPath(path, input.cwd);
if (!loc || !existsSync(statePath(loc.runId)) || ['state.json', 'events.jsonl'].includes(loc.rel)) process.exit(0);

const abs = resolve(input.cwd || '.', path);
const sha = sha256File(abs);
const owner = ownerOfRunPath(loc.rel);
const by = input.agent_type || 'coordinator';
let version = null;
if (sha && abs.endsWith('.md')) {
  version = readFileSync(abs, 'utf8').match(/^---[\s\S]*?^version:\s*(\d+)/m)?.[1] ?? null;
  if (version) version = Number(version);
}

let modifiedDone = false;
try {
  updateState(loc.runId, (s) => {
    if (!owner) return;
    const n = s.nodes[owner];
    n.last_write = { sha256: sha, at: new Date().toISOString(), by, version };
    if (['pending', 'running', 'stale', 'failed'].includes(n.status)) n.status = 'written';
    else if (n.status === 'done' && n.sha256 !== sha) {
      // A completed artifact changed: it needs re-checking and everything downstream is stale.
      modifiedDone = true;
      invalidateIn(s, downstreamOf([owner]), `upstream artifact ${loc.rel} was modified after completion`);
      n.status = 'written';
    }
  });
} catch (err) {
  process.stderr.write(`[post-write-state] could not update state: ${err.message}\n`);
}
appendEvent(loc.runId, { type: 'artifact_written', path: loc.rel, owner, by, sha256: sha, version, modified_after_done: modifiedDone || undefined });

if (owner) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: {
      hookEventName: 'PostToolUse',
      additionalContext: `[post-write-state] Recorded ${loc.rel} (owner ${owner}, v${version ?? '?'}, sha256 ${sha?.slice(0, 12)}) in runs/${loc.runId}/state.json.`,
    },
  }));
}
process.exit(0);
