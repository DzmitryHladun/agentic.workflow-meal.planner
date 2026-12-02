# Quality gates

The **validator** evaluates every *active* gate and writes the results to `artifacts/10-validation-report.md`. Gate ownership and escalation are defined in `workflow/dag.json` (`gates`). The coordinator never decides who to re-run by itself. It passes the failed gate IDs to `state.mjs gate-result`, which works out the targeted retry deterministically.

A gate is active unless it has a `condition` flag that the coordinator did not set during planning.

| Gate | Name | Pass criterion | Evidence (artifacts) | First retry | Escalation (same gate fails again) |
|---|---|---|---|---|---|
| G1 | Allergen-free | No served recipe contains an ingredient that matches a declared allergen of anyone who eats it. Checked with the MCP tool `check_allergens` over each served recipe's ingredient list. | 01, 03, 05 | menu-composer | recipe-researcher |
| G2 | Diet respected per person | Every portion assigned to a person complies with that person's diet (vegetarian, vegan, halal, no pork and so on). Shared meals give the restricted person a compliant variant. | 01, 05 | menu-composer | recipe-researcher |
| G3 | Daily energy within ±10% | For every person and every day: \|planned kcal − target kcal\| ≤ 10% of target. The weekly average must be within ±5%. *Active only with flag `calorie_targets`.* | 02, 04, 05 | menu-composer | recipe-nutrition-analyst |
| G4 | Within budget | `09-budget.md` weekly total ≤ the budget in `01-requirements.md`, in the requirements currency. | 01, 06, 09 | grocery-list-builder | menu-composer |
| G5 | Prep time within limits | Active prep minutes per day ≤ the weekday or weekend limit in the requirements, including any batch-cooking session on its own day. | 01, 07 | prep-scheduler | menu-composer |
| G6 | Variety | No recipe appears more than twice in the week, unless the extra appearances are explicitly marked as planned leftovers. No identical consecutive dinners. | 05 | menu-composer | — |
| G7 | Coverage | Every requested day × meal slot is filled for every person who eats that meal. | 01, 05 | menu-composer | — |
| G8 | Real sources | Every recipe in 05 links to a source page that exists, and every price in 06 cites a shop or price page. The validator spot-checks at least 5 URLs (or all of them if there are fewer) with WebFetch. A 404 or unrelated page fails the gate. | 03, 05, 06, 02 | owner of the bad citation (named in findings) | — |
| G9 | Medical diet compliance | `08-diet-compliance.md` verdict is `COMPLIANT`, or every `ISSUE` row has been resolved in the menu. *Active only with flag `medical_diet`.* | 05, 08 | menu-composer | recipe-researcher |

## Report format (validator)

```markdown
## Gate results
| Gate | Status | Findings | Responsible |
|---|---|---|---|
| G1 | PASS | — | menu-composer |
| G4 | FAIL | Total €131.40 > budget €120.00 | grocery-list-builder |
```

`Status` is one of `PASS`, `FAIL` or `SKIPPED` (for an inactive gate). The final line of the report is exactly one of:

```
VERDICT: PASS
VERDICT: FAIL G4,G8 [G8:recipe-researcher]
```

The bracket after a FAIL verdict names the agent responsible for each gate whose owner comes from the findings (only G8).

## Retry rules
1. FAIL → `state.mjs gate-result FAIL --failed G4,G8 --also recipe-researcher`
   - This marks each gate owner as stale. If the gate already failed in an earlier validation, its escalation agents are marked stale too.
   - Every node downstream of those agents is also marked stale.
2. The coordinator re-runs only the stale nodes, then the validator.
3. The retry limit is `max_gate_retries` (3) targeted retries per approval round. If the gates still fail after that (the 4th failed validation), `state.mjs` marks the run `blocked`. Nothing downstream runs (no synthesis, no approval, no HTML), and the unresolved gates are reported to the user.
