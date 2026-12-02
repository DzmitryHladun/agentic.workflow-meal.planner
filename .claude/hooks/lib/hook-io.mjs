// Small helpers shared by all hooks. Hooks read one JSON payload from stdin.
import { readFileSync } from 'node:fs';

export function readInput() {
  try {
    const raw = readFileSync(0, 'utf8');
    return raw.trim() ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

/**
 * Block a PreToolUse call with the structured decision (permissionDecision: "deny").
 * The reason is fed back to the model; stderr carries it too for transcripts.
 */
export function block(reason) {
  process.stdout.write(JSON.stringify({
    hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'deny', permissionDecisionReason: reason },
  }));
  process.stderr.write(`${reason}\n`);
  process.exit(0);
}

/** Path the tool is about to touch, for file-editing tools. */
export const targetPath = (toolInput = {}) => toolInput.file_path || toolInput.notebook_path || toolInput.path || null;

export const FILE_TOOLS = new Set(['Write', 'Edit', 'MultiEdit', 'NotebookEdit']);
export const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

/** Heuristic: does a shell command write, move or delete files? */
export const WRITE_LIKE_SHELL = /(^|[^-<>=!])>{1,2}(?!&)|\btee\b|\bcp\b|\bmv\b|\brm\b|\bdel\b|\btouch\b|\bsed\b[^|]*\s-i|\bSet-Content\b|\bAdd-Content\b|\bOut-File\b|\bNew-Item\b|\bCopy-Item\b|\bMove-Item\b|\bRemove-Item\b|writeFile|appendFile|\bnode\s+(-e|--eval|-p)\b|\bpython\d?\b|\bperl\b|\bdd\b/i;
