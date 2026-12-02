#!/usr/bin/env node
// UserPromptSubmit: the ONLY writer of runs/<id>/approval.json.
// The human approves or rejects by typing exactly:
//   APPROVE <run-id>
//   REJECT <run-id>: <feedback>
// The hook (not the model) records the decision together with the sha256 of the
// weekly plan it applies to. The approval-gate-guard later re-hashes the plan, so
// any change after approval invalidates it.
import { existsSync } from 'node:fs';
import { readInput } from './lib/hook-io.mjs';
import {
  appendEvent, approvalPath, artifactPath, readState, sha256File, statePath, toRepoPath, updateState, writeJsonAtomic,
} from '../skills/workflow-state/scripts/state-lib.mjs';

const input = readInput();
const prompt = String(input.prompt || '').trim();
const approve = prompt.match(/^APPROVE\s+(\S+)\s*$/);
const reject = prompt.match(/^REJECT\s+([^\s:]+)\s*:\s*([\s\S]+)$/);
if (!approve && !reject) process.exit(0);

const runId = (approve || reject)[1];
const context = (text) => {
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext: `[approval-recorder] ${text}` } }));
  process.exit(0);
};

if (!existsSync(statePath(runId))) context(`No run "${runId}" exists; nothing recorded.`);
const state = readState(runId);
const planFile = artifactPath(runId, 'weekly-plan-builder');
const planSha = sha256File(planFile);
const planNode = state.nodes['weekly-plan-builder'];
if (!planSha || planNode.status !== 'done' || planNode.sha256 !== planSha) {
  context(`Run ${runId} has no completed weekly plan awaiting approval (weekly-plan-builder: ${planNode.status}); nothing recorded.`);
}

const status = approve ? 'approved' : 'rejected';
const record = {
  run_id: runId,
  status,
  round: state.approval.round,
  plan_path: toRepoPath(planFile),
  plan_sha256: planSha,
  feedback: reject ? reject[2].trim() : null,
  decided_at: new Date().toISOString(),
  decided_by: 'human',
  source: 'UserPromptSubmit hook (approval-recorder)',
  session_id: input.session_id ?? null,
};
writeJsonAtomic(approvalPath(runId), record);
updateState(runId, (s) => {
  s.approval.status = status;
  s.approval.history.push({ round: record.round, status, feedback: record.feedback, plan_sha256: planSha, decided_at: record.decided_at });
});
appendEvent(runId, { type: 'approval_recorded', status, round: record.round, plan_sha256: planSha, feedback: record.feedback });

context(
  approve
    ? `Human APPROVED run ${runId} (round ${record.round}, plan sha256 ${planSha.slice(0, 12)}). Continue the /plan-meals coordinator: run html-builder now.`
    : `Human REJECTED run ${runId} (round ${record.round}) with feedback: "${record.feedback}". Continue the /plan-meals coordinator: route the feedback (references/feedback-routing.md), run state.mjs revise, re-run affected agents, validate, rebuild the plan and ask again.`,
);
