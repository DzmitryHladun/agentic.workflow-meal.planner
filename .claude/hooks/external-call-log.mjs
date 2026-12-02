#!/usr/bin/env node
// PostToolUse (mcp__meal-data__.*|WebSearch|WebFetch): audit trail of external
// information sources used by the workflow, appended to the current run's events.jsonl.
import { readInput } from './lib/hook-io.mjs';
import { appendEvent, getCurrentRun } from '../skills/workflow-state/scripts/state-lib.mjs';

const input = readInput();
const runId = getCurrentRun();
if (!runId) process.exit(0);

const args = JSON.stringify(input.tool_input ?? {});
const response = input.tool_response;
const isError = Boolean(response?.isError) || (typeof response === 'string' && /^Error:/.test(response));

appendEvent(runId, {
  type: input.tool_name?.startsWith('mcp__') ? 'mcp_call' : 'web_call',
  tool: input.tool_name,
  by: input.agent_type || 'coordinator',
  args: args.length > 300 ? `${args.slice(0, 300)}…` : args,
  ok: !isError,
  duration_ms: input.duration_ms,
});
process.exit(0);
