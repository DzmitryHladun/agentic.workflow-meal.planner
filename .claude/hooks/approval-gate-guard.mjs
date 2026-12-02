#!/usr/bin/env node
// PreToolUse guard (Write|Edit|MultiEdit|NotebookEdit|Bash|PowerShell).
// 1. The final HTML (runs/<id>/output/meal-plan.html) may only be written when
//    approval.json says "approved" AND its plan_sha256 equals the sha256 of the
//    current artifacts/11-weekly-plan.md (deterministic human-approval check).
// 2. approval.json can never be written by the model; only the approval-recorder
//    UserPromptSubmit hook writes it from the human's own reply.
import { readInput, block, targetPath, FILE_TOOLS, SHELL_TOOLS, WRITE_LIKE_SHELL } from './lib/hook-io.mjs';
import { approvalCheck, getCurrentRun, locateRunPath } from '../skills/workflow-state/scripts/state-lib.mjs';

const input = readInput();
const tool = input.tool_name;
const ti = input.tool_input || {};

function guardHtml(runId) {
  const check = approvalCheck(runId);
  if (!check.valid) {
    block(
      `[approval-gate-guard] Blocked: the final meal-plan.html for run ${runId} cannot be written — ${check.reason}. ` +
        `Present the weekly plan and wait for the human to reply "APPROVE ${runId}".`,
    );
  }
}

if (FILE_TOOLS.has(tool)) {
  const loc = locateRunPath(targetPath(ti), input.cwd);
  if (loc?.rel === 'approval.json') {
    block('[approval-gate-guard] Blocked: approval.json is written only by the approval-recorder hook from the human\'s APPROVE/REJECT reply.');
  }
  if (loc?.rel === 'output/meal-plan.html') guardHtml(loc.runId);
} else if (SHELL_TOOLS.has(tool)) {
  const cmd = String(ti.command || '');
  if (WRITE_LIKE_SHELL.test(cmd)) {
    if (/approval\.json/i.test(cmd)) {
      block('[approval-gate-guard] Blocked: shell commands may not create or modify approval.json.');
    }
    if (/meal-plan\.html/i.test(cmd)) {
      const runId = cmd.match(/runs[\\/]+([^\\/\s"']+)[\\/]/)?.[1] || getCurrentRun();
      if (runId) guardHtml(runId);
      else block('[approval-gate-guard] Blocked: cannot determine the run for meal-plan.html; no approved plan.');
    }
  }
}
process.exit(0);
