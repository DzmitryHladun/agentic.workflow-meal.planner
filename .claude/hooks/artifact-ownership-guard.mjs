#!/usr/bin/env node
// PreToolUse guard (Write|Edit|MultiEdit|NotebookEdit): explicit artifact ownership.
// - A workflow subagent (agent_type = a node id in workflow/dag.json) may write
//   only its own artifact inside runs/<id>/.
// - The coordinator (main session) produces no meal content: it may write
//   runs/<id>/input.md but no artifact, and never state.json/events.jsonl directly
//   (state changes go through state.mjs so they are validated and locked).
import { readInput, block, targetPath } from './lib/hook-io.mjs';
import { locateRunPath, nodeById, ownerOfRunPath } from '../skills/workflow-state/scripts/state-lib.mjs';

const input = readInput();
const agent = input.agent_type || null;
const workflowAgent = agent && nodeById(agent) ? agent : null;
const path = targetPath(input.tool_input);
const loc = locateRunPath(path, input.cwd);

if (!loc) {
  // Outside runs/: workflow subagents have no business writing there.
  if (workflowAgent) block(`[artifact-ownership-guard] Blocked: ${agent} may only write its own artifact under runs/<run-id>/ (tried ${path}).`);
  process.exit(0);
}

const owner = ownerOfRunPath(loc.rel);

if (['state.json', 'events.jsonl'].includes(loc.rel)) {
  block(`[artifact-ownership-guard] Blocked: ${loc.rel} is managed by state.mjs and the hooks; use node .claude/skills/workflow-state/scripts/state.mjs instead.`);
}

if (agent) {
  if (!workflowAgent) {
    block(`[artifact-ownership-guard] Blocked: subagent "${agent}" is not a workflow agent and may not write into runs/.`);
  }
  if (owner !== workflowAgent) {
    block(
      `[artifact-ownership-guard] Blocked: ${workflowAgent} owns only ${nodeById(workflowAgent).artifact}; ` +
        `${loc.rel} ${owner ? `is owned by ${owner}` : 'is not a workflow artifact'}.`,
    );
  }
  process.exit(0);
}

// Main session = coordinator.
if (owner) {
  block(
    `[artifact-ownership-guard] Blocked: the coordinator produces no meal content. ${loc.rel} is owned by the ${owner} subagent — ` +
      'launch it (with the findings/feedback in the prompt) instead of editing the artifact directly.',
  );
}
process.exit(0);
