# Feedback routing (on a human REJECT)

Turn the human's rejection feedback into the **smallest set of most-upstream agents** that must change. Then run:

```bash
node .claude/skills/workflow-state/scripts/state.mjs revise --agents <a,b>
```

`revise` invalidates those agents **and every downstream artifact** (DAG cascade), so you never list downstream agents yourself. The validator, the weekly-plan-builder and the html-builder always re-run after any content change.

| Feedback is about… | Example | Agents to pass to `revise` |
|---|---|---|
| Household facts, allergies, diets, budget, location, days or meals, time limits | "Actually the budget is EUR 100", "add my mother on weekends" | `requirements-formalizer`. First append the change to `input.md` under `## Clarifications`. |
| Energy targets themselves | "Targets are too high for me, I'm trying to lose weight" | `requirements-formalizer` if a goal changed; otherwise `nutrition-target-calculator` |
| Specific dishes, swaps, more or less of an ingredient, variety, portion sizes | "more fish, fewer eggs", "no soup on Monday" | `menu-composer`. Add `recipe-researcher` as well if the current pool lacks enough suitable recipes (check 03-recipes). |
| Recipe facts (wrong ingredients, broken link, too complex) | "R07 link is dead" | `recipe-researcher` |
| Nutrition numbers of a recipe | "that pasta can't be 400 kcal" | `recipe-nutrition-analyst` |
| Prices, shops, pack sizes | "use Lidl prices", "too expensive" | `grocery-list-builder`. If the fix needs different dishes, add `menu-composer`. |
| Cooking times, batch day, prep order | "I can't cook on Sunday, use Saturday" | `prep-scheduler`. Add `menu-composer` if dishes must change. |
| Medical-diet concerns | "too many carbs at breakfast for my diabetes" | `menu-composer`. `diet-compliance-reviewer` re-runs automatically downstream. |
| Presentation only (wording, order, level of detail, language) | "shorter recipes section", "show prices per day" | `weekly-plan-builder` |

## Rules
1. When in doubt between two agents, pick the **upstream** one. Too much invalidation costs time; too little leaves the feedback unaddressed.
2. Quote the feedback verbatim in each re-run agent's prompt as `Human feedback (round N): "…"`. `state.mjs next` also returns it as the `retry_context`.
3. Tell the user in one line which parts will be revised and which will be kept.
4. Feedback that changes requirements also needs the requirements re-confirmed with the user before planning continues.
