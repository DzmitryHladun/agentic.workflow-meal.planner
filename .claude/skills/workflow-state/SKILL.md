---
name: workflow-state
description: Reusable persisted workflow state for DAG-based agent workflows - create/resume runs, compute the ready set for parallel execution, record completion with artifact hashes, cascade invalidation for targeted retries, record quality-gate verdicts with retry limits, and verify human approval. Use whenever the coordinator needs to know or change where a run is.
user-invocable: false
allowed-tools: Bash(node .claude/skills/workflow-state/scripts/state.mjs *)
---

# Workflow state

All progress is kept in `runs/<run-id>/state.json`, with an audit log in `runs/<run-id>/events.jsonl`. **Never edit these files by hand.** The ownership hook blocks it; use the CLI. The dependency graph, the conditional nodes, gate ownership and the retry limits come from `workflow/dag.json`.

```bash
S="node .claude/skills/workflow-state/scripts/state.mjs"
```

| Command | Purpose |
|---|---|
| `$S init "<request>" [--id <id>]` | Creates `runs/<id>/` (input.md, artifacts/, output/, state.json, events.jsonl) and sets it as the current run |
| `$S resume [<id>]` | Recovers after an interruption. `running` nodes go back to `pending`, or to `written` if their artifact is complete. A `done` node whose artifact is missing or changed goes to `stale`, and so does everything downstream. Prints `next`. |
| `$S plan --flags medical_diet,calorie_targets` | Activates conditional nodes and gates (others become `skipped`). Requires the requirements to be done. |
| `$S next` | `ready` (launch all of these **in parallel**), `needs_check` (artifact written, run artifact-validator), `in_progress`, `waiting` (what is blocking) |
| `$S start <node…>` | Marks nodes `running` before launching their agents |
| `$S done <node>` | Artifact checked and OK → `done`. Records its sha256; the weekly plan opens an approval round. |
| `$S fail <node> --reason "…"` | The node failed; the run is blocked after `max_attempts_per_node` |
| `$S invalidate <node…> --reason "…"` | Marks the nodes **and all downstream nodes** `stale` |
| `$S gate-result PASS` / `FAIL --failed G4,G8 [--also <node>]` | Records the validator verdict. FAIL computes the targeted retry set from the gate owners (escalating on a repeat failure) and invalidates it with a downstream cascade. After `max_gate_retries` it blocks the run. |
| `$S approval` | Syncs and verifies `approval.json`: it must say approved **and** the plan sha256 must equal the current weekly plan |
| `$S revise --agents a,b` | After a human REJECT: invalidates the routed agents and everything downstream, and starts a new retry budget |
| `$S unblock --reason "…"` | Clears a blocked run after a human decision (e.g. a raised budget) and starts a fresh retry budget. Follow it with `invalidate` on the affected nodes. |
| `$S status [<id>]` / `$S list` | Human-readable status table / all runs |

Global option: `--run <id>`. The default is the run named in `runs/current-run`.

## Node statuses
`pending` → `running` → `written` (set by the PostToolUse hook when the artifact is saved) → `done`. Also: `stale` (needs a re-run), `failed`, `skipped` (inactive conditional node).

## Guarantees
- Writes are **lock-protected and atomic** (temp file then rename), so parallel agents' hooks never corrupt the state.
- **Resume never repeats completed work.** A `done` artifact whose sha256 is unchanged is kept. Only `pending`, `stale` and `failed` nodes are scheduled again.
- **Approval is pinned to content.** A changed weekly plan invalidates an earlier approval.
