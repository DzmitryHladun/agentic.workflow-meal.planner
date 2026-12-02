# Meal & Grocery Planner: agentic workflow

This repository is a Claude Code workflow. From a short request it produces a weekly meal plan that is checked for allergens, diets, calories and budget, together with a priced grocery list and a prep schedule.

The user starts it with `/plan-meals <request>`. The result is `runs/<run-id>/output/meal-plan.html`.

## Architecture (hub and spoke, model-driven)
- **Coordinator (hub):** the `/plan-meals` skill (`.claude/skills/plan-meals/SKILL.md`), which runs in the **main session**.
  - It gathers and confirms the requirements, plans the DAG, launches the subagents, runs the quality gates, handles human approval, and persists and resumes state.
  - It **never writes meal content**.
  - It must be the main session because subagents cannot ask the user questions and cannot launch other agents.
- **Subagents (spokes):** `.claude/agents/*.md`. Each has a single responsibility and owns exactly one artifact.

| Agent | Owns (under `runs/<id>/`) | External sources |
|---|---|---|
| requirements-formalizer | artifacts/01-requirements.md | — |
| nutrition-target-calculator | artifacts/02-nutrition-targets.md | MCP `calculate_energy_needs`, web (EFSA/NHS…) |
| recipe-researcher | artifacts/03-recipes.md | MCP TheMealDB (`search_recipes`, `get_recipe`), MCP `check_allergens`, web |
| recipe-nutrition-analyst | artifacts/04-recipe-nutrition.md | MCP Open Food Facts (`get_ingredient_nutrition`), web (USDA) |
| menu-composer | artifacts/05-menu.md | MCP `check_allergens` |
| grocery-list-builder | artifacts/06-grocery-list.md | web (local supermarket prices) |
| prep-scheduler | artifacts/07-prep-schedule.md | — |
| diet-compliance-reviewer *(conditional: `medical_diet`)* | artifacts/08-diet-compliance.md | web (Diabetes UK, Coeliac UK, NHS…) |
| budget-aggregator | artifacts/09-budget.md | — |
| validator *(quality gate)* | artifacts/10-validation-report.md | MCP `check_allergens`, WebFetch spot-checks |
| weekly-plan-builder *(synthesis)* | artifacts/11-weekly-plan.md | — |
| html-builder | output/meal-plan.html | — |

## Execution flow (`workflow/dag.json` is the single source of truth)
```
requirements-formalizer
 → ∥ [nutrition-target-calculator, recipe-researcher]
 → recipe-nutrition-analyst
 → menu-composer
 → ∥ [grocery-list-builder, prep-scheduler, diet-compliance-reviewer*]
 → budget-aggregator
 → validator (gates; targeted retry + downstream cascade, max 3 retries)
 → weekly-plan-builder → human approval (REJECT → targeted revision → re-approval)
 → html-builder
```
- The coordinator calls `state.mjs next` and launches **every ready node in one message**, so independent agents run in parallel. Dependent agents run in sequence.
- Dynamic selection: `state.mjs plan --flags …` activates conditional nodes and gates from the confirmed requirements.
  - `medical_diet` → diet-compliance-reviewer and gate G9.
  - `calorie_targets` → gate G3.

## Execution rules
1. **Requirements first.** Missing critical fields are asked with AskUserQuestion (`references/requirements-checklist.md`) and recorded verbatim in `runs/<id>/input.md`. The formalized requirements must be **confirmed by the user** before planning.
2. **Artifacts are structured Markdown.** The contract is `.claude/skills/artifact-validator/references/artifact-schemas.md`:
   - front matter: `artifact`, `run_id`, `owner`, `version`, `depends_on: [name@version]`, `status`;
   - fixed `##` sections in a fixed order, exact table headers, and `## Assumptions` and `## Sources` (with real links).
3. **Structural check before dependent work.** After each group, the coordinator runs `check-artifact.mjs` on each written artifact. Only a passing artifact is marked `done`, so its dependents can start. A failure re-runs the agent once, then marks it `failed`.
4. **Quality gates G1–G9** (`workflow/gates.md`) are evaluated by the validator, which ends its report with `VERDICT: PASS` or `VERDICT: FAIL G…`.
   - `state.mjs gate-result` works out the **targeted retry** deterministically from the gate owners and escalation in `dag.json`.
   - It invalidates only those agents **plus their downstream artifacts**. Everything else is kept.
   - After **3 retries** the run is `blocked`: dependent work stops and the unresolved gates are reported. The human can change the requirements, followed by `state.mjs unblock`.
5. **Human approval is deterministic.**
   - The human replies `APPROVE <run-id>` or `REJECT <run-id>: <feedback>`.
   - The `approval-recorder` UserPromptSubmit hook, not the model, writes `approval.json` with the sha256 of the weekly plan.
   - The `approval-gate-guard` PreToolUse hook re-hashes the plan and blocks `meal-plan.html` unless the hashes match. Any change to the plan invalidates the approval.
   - A rejection is routed by `references/feedback-routing.md` to the most upstream affected agents, using `state.mjs revise`. The plan is then revised, re-validated and submitted again.
6. **State is persisted** in `runs/<id>/state.json` (lock-protected, atomic writes) and `events.jsonl` (an audit log of node starts and completions, artifact writes, MCP and web calls, gate results and approvals).
   - `/plan-meals resume <run-id>` continues from the stored state.
   - Interrupted `running` nodes are re-run, or only re-checked if their artifact was fully written.
   - A `done` artifact is kept unless its sha256 changed.

## Skills (`.claude/skills/`)
- `plan-meals`: the coordinator procedure (user-invocable slash command).
- `workflow-state` *(reusable)*: the `state.mjs` CLI plus `state-lib.mjs`, shared with the hooks.
- `artifact-validator` *(reusable)*: `check-artifact.mjs` plus the artifact schemas.
- `meal-plan-html-theme` *(reusable)*: a fixed standalone HTML template and render rules.

## Hooks (`.claude/settings.json` → `.claude/hooks/`)
| Event | Hook | Purpose |
|---|---|---|
| PreToolUse `Write\|Edit\|MultiEdit\|NotebookEdit\|Bash\|PowerShell` | approval-gate-guard | Blocks `meal-plan.html` without a valid, hash-matching approval, and blocks any model write to `approval.json` |
| PreToolUse `Write\|Edit\|MultiEdit\|NotebookEdit` | artifact-ownership-guard | A subagent (identified by `agent_type`) may write only its own artifact. The coordinator may write only `input.md`. Nobody edits `state.json` or `events.jsonl` directly. |
| PostToolUse `Write\|Edit\|MultiEdit\|NotebookEdit` | post-write-state | Records each artifact write (sha256, version, writer) in `state.json` and `events.jsonl`. Marks downstream work stale if a completed artifact changes. |
| PostToolUse `mcp__meal-data__.*\|WebSearch\|WebFetch` | external-call-log | Audit trail of the external sources used |
| UserPromptSubmit | approval-recorder | Turns the human's `APPROVE`/`REJECT` message into `approval.json` |

The guards deny through the JSON `permissionDecision: "deny"` output.

## MCP server
`meal-data` is a custom Node stdio server in `mcp/meal-data/`, configured in `.mcp.json`. It needs no API keys.

| Tool | Data source |
|---|---|
| `search_recipes`, `get_recipe`, `list_facets` | TheMealDB, public test key `1` |
| `get_ingredient_nutrition` | Open Food Facts search API; throttled and cached in `.cache/` |
| `calculate_energy_needs` | Deterministic: Mifflin-St Jeor for adults, Schofield for children |
| `check_allergens` | Deterministic screen for the EU-14 allergens and common diets |

## Working on this repo
- Run `npm test` (offline: state machine, hooks, artifact checks, MCP logic) and `npm run test:live` (MCP server against the live APIs).
- New or changed agents, skills and `.mcp.json` entries are loaded when a Claude Code session starts, so restart the session after editing them.
- Never commit secrets. `.env` and `settings.local.json` are git-ignored.
