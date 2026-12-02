# Sample runs

Each folder is one workflow run, stored with everything it produced:

| File | Contents |
|---|---|
| `input.md` | The original request plus the clarification Q&A, verbatim |
| `artifacts/01…11-*.md` | The structured artifacts (versions show retries and revisions) |
| `output/meal-plan.html` | The final, human-approved output |
| `state.json` | The persisted workflow state: node statuses, hashes, validation history, approval rounds |
| `events.jsonl` | The audit log: node starts and completions, artifact writes, MCP and web calls, gate results, approvals, resumes |
| `approval.json` | The last human decision, written by the approval-recorder hook (status, round, plan sha256, feedback) |

## Scenario prompts

### 1. Family, nut allergy, vegetarian adult (gate failure → targeted retry)
```
/plan-meals Plan a week of meals for 2 adults and 1 kid (age 6). One adult is vegetarian, the kid has a nut allergy. ~EUR 120/week, max 30 min cooking on weeknights, Mediterranean preferred, we live in Kraków.
```

### 2. Type-2 diabetes, high protein (conditional agent + REJECT → revision → APPROVE)
```
/plan-meals I'm a 52-year-old man with type 2 diabetes, 95 kg, 180 cm, office job. I want high-protein meals for 7 days, breakfast lunch and dinner, budget £50 for the week, max 20 minutes cooking on weekdays. I live in Manchester and shop at Tesco.
```
At approval, reply first with `REJECT <run-id>: more fish, fewer eggs`, then `APPROVE <run-id>`.

### 3. Vegan couple, 5 days (interruption + resume)
```
/plan-meals Vegan meal plan for a couple in Berlin, Monday to Friday, lunches and dinners only, EUR 70 total, we like Asian and Middle Eastern food, 40 minutes max per evening.
```
While the parallel group (grocery list / prep schedule) is running, close the Claude Code session. Then start a new session and run `/plan-meals resume <run-id>`.
