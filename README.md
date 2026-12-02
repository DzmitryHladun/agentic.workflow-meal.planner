# Meal & Grocery Planner: a reliable agentic workflow in Claude Code

This workflow turns a short request into a **weekly meal plan**. The plan is:

- checked for allergens, diets, calories and budget;
- accompanied by a priced grocery list and a prep schedule;
- approved by a human;
- delivered as a standalone **HTML** page.

It is built entirely from Claude Code primitives: a coordinator skill, 12 subagents, reusable skills, hooks and a custom MCP server.

```
/plan-meals Plan a week of meals for 2 adults and 1 kid (age 6). One adult is vegetarian,
the kid has a nut allergy. ~EUR 120/week, max 30 min cooking on weeknights,
Mediterranean preferred, we live in Kraków.
```
→ `runs/<run-id>/output/meal-plan.html`

The architecture, execution rules, gates and hooks are documented in [CLAUDE.md](CLAUDE.md).

---

## Prerequisites
| Requirement | Notes |
|---|---|
| [Claude Code](https://docs.claude.com/en/docs/claude-code) | CLI, desktop or IDE extension, signed in to an account with access. Tested with 2.1.x. |
| Node.js ≥ 20 | Runs the MCP server, hooks and state scripts. Tested with Node 24. Python is **not** needed. |
| Internet access | TheMealDB, Open Food Facts, web search and fetch |

**No API keys or secrets are required.** TheMealDB is used with its public test key `1`, and Open Food Facts is keyless.

Optional variables are documented in [.env.example](.env.example): `MEALDB_API_KEY` and `OFF_USER_AGENT`. Set them as environment variables in the shell that launches `claude`. **Never commit a `.env` file**; it is git-ignored.

> **Corporate networks with TLS inspection:** if `npm run test:live` fails with `fetch failed`, set `NODE_EXTRA_CA_CERTS` to your corporate root CA bundle before starting `claude`. Claude Code passes it through to the MCP server.

## Setup (from a clean checkout)
```bash
git clone <this repo> meal-planner && cd meal-planner
npm ci                 # installs @modelcontextprotocol/sdk + zod for the MCP server
npm test               # offline tests: state machine, hooks, artifact checks, MCP logic
npm run test:live      # optional: MCP server against the live APIs
claude                 # start Claude Code in the repo root
```
1. On first start, accept the workspace trust dialog. Then **approve the project MCP server `meal-data`** when prompted (`.mcp.json`).
   - Check it with `claude mcp list`: `meal-data` should show as connected. Inside a session, use `/mcp`.
   - If you dismissed the prompt, run `claude mcp reset-project-choices` and restart.
   - **Organisation policy can block it.** If `meal-data` is missing from `claude mcp list` entirely (not even "pending approval"), your managed settings probably set `allowManagedMcpServersOnly: true`. Only servers your admin allow-lists can run, and a repo cannot override that. Ask your admin to allow-list the server command `node <repo>/mcp/meal-data/server.mjs`. Until then the agents fall back to WebSearch/WebFetch and note this in their artifacts. `npm run test:live` still verifies the server outside Claude Code.
2. The project settings (`.claude/settings.json`) register the hooks and pre-approve the workflow's own tools: the meal-data MCP tools, WebSearch and WebFetch, writes under `runs/`, and the two workflow scripts.

## Run
In Claude Code, from the repo root:
```
/plan-meals <your request>
```
The coordinator then:
1. Asks a **batch of clarifying questions** for anything missing (allergies, budget, location, time limits…) and asks you to **confirm** the formalized requirements.
2. Shows the execution plan, e.g. which agents run in parallel, whether the medical-diet reviewer is active, and which quality gates apply.
3. Runs the agents and reports progress. Quality-gate failures trigger **targeted retries**, at most 3.
4. Presents the weekly plan (`runs/<id>/artifacts/11-weekly-plan.md`) for **your approval**. Reply with exactly one of:
   ```
   APPROVE <run-id>
   REJECT <run-id>: <what should change>
   ```
   A rejection revises only the affected parts and asks again. "ok" or "looks good" is **not** accepted: approval is recorded by a hook from your exact message and pinned to the plan's hash.
5. Renders `runs/<id>/output/meal-plan.html`. Open it in any browser; it has no external dependencies.

## Resume after an interruption
State is saved after every step in `runs/<run-id>/state.json`. If the session is closed, crashes or the machine restarts:
```bash
claude                      # new session in the repo root
/plan-meals resume <run-id> # or just: /plan-meals resume  (uses runs/current-run)
```
Completed artifacts whose hash is unchanged are kept. Only pending, interrupted, failed or stale work runs again. To inspect a run without Claude:
```bash
node .claude/skills/workflow-state/scripts/state.mjs status --run <run-id>
node .claude/skills/workflow-state/scripts/state.mjs list
```

## Repository layout
```
CLAUDE.md                       workflow documentation and execution rules (loaded by Claude Code)
.mcp.json                       project MCP server: meal-data
.claude/settings.json           hooks + permissions
.claude/agents/                 12 subagents (one artifact each)
.claude/skills/plan-meals/      coordinator (/plan-meals) + requirements checklist + feedback routing
.claude/skills/workflow-state/  reusable: persisted DAG state CLI (state.mjs) + shared library
.claude/skills/artifact-validator/  reusable: deterministic artifact checker + artifact schemas
.claude/skills/meal-plan-html-theme/ reusable: standalone HTML template + render rules
.claude/hooks/                  PreToolUse / PostToolUse / UserPromptSubmit hooks (Node)
workflow/dag.json               DAG, conditional nodes, gate owners, retry limits
workflow/gates.md               quality gate definitions
mcp/meal-data/                  custom MCP server (TheMealDB, Open Food Facts, energy calc, allergen screen)
tests/unit, tests/live          node:test suites
runs/<run-id>/                  one folder per run: input.md, artifacts/, output/, state.json, events.jsonl, approval.json
```
