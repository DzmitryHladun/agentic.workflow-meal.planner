# Artifact schemas

This file is the single source of truth for the structure of every workflow artifact. Two things depend on it:

- **Agents** follow it when they write an artifact.
- **`check-artifact.mjs`** parses it. Keep the `### <file>` headings and the `- key: value` bullets in exactly this format.

## Common contract (all Markdown artifacts)

Every artifact starts with YAML front matter:

```yaml
---
artifact: 05-menu            # file name without .md
run_id: 20261013-1015-family-nut-free
owner: menu-composer         # must equal the DAG owner
version: 2                   # integer; 1 for the first write, +1 on every rewrite
depends_on: [01-requirements@1, 02-nutrition-targets@1, 04-recipe-nutrition@2]
status: final                # draft | final
---
```

Rules:

- `depends_on` lists every input artifact the agent read, each with the **version it read**. The checker compares these with the inputs' current versions, so an artifact built from stale inputs fails.
- After the front matter comes `# <Title>`, then the sections listed for that artifact **in that order**, as `## ` headings. Extra `###` sub-headings are allowed inside sections.
- Every artifact ends with `## Assumptions` and `## Sources`.
  - Where `sources: required`, the Sources section holds at least one `http(s)://` link. Each external fact must be traceable to a link.
  - Where `sources: optional`, the section may instead name the internal inputs it was derived from.
- The artifact contains no placeholders: no `TODO`, `TBD`, `lorem`, `{{…}}` or `[insert …]`.
- Money is always written with its currency code (`EUR 12.40`). Energy is in `kcal`, mass in `g` or `kg`, time in `min`.

---

### 01-requirements.md
- owner: requirements-formalizer
- sources: optional
- sections: Summary | Household | Plan scope | Budget | Cooking constraints | Preferences | Location & shopping | Workflow flags | Assumptions | Sources
- must_match: `^\| *Person *\|`
- must_match: `medical_diet: *(yes|no)`
- must_match: `calorie_targets: *(yes|no)`

### 02-nutrition-targets.md
- owner: nutrition-target-calculator
- sources: required
- sections: Summary | Targets per person | Method | Guideline notes | Assumptions | Sources
- must_match: `^\| *Person *\| *kcal/day *\|`

### 03-recipes.md
- owner: recipe-researcher
- sources: required
- sections: Summary | Candidate recipes | Recipe details | Excluded candidates | Assumptions | Sources
- must_match: `^\| *ID *\| *Recipe *\|`
- must_match: `^### R\d{2}`

### 04-recipe-nutrition.md
- owner: recipe-nutrition-analyst
- sources: required
- sections: Summary | Per-serving nutrition | Ingredient data | Assumptions | Sources
- must_match: `^\| *ID *\| *Recipe *\| *Servings *\| *kcal *\|`

### 05-menu.md
- owner: menu-composer
- sources: required
- sections: Summary | Weekly grid | Portions per person | Daily energy check | Leftovers & reuse | Assumptions | Sources
- must_match: `^\| *Day *\|`
- must_match: `^\| *Day *\| *Person *\| *Planned kcal *\| *Target kcal *\| *Deviation % *\|`

### 06-grocery-list.md
- owner: grocery-list-builder
- sources: required
- sections: Summary | Shopping list | Pantry staples assumed | Assumptions | Sources
- must_match: `^\| *Aisle *\| *Item *\| *Quantity *\| *Used in *\| *Est\. price *\| *Price source *\|`
- must_match: `^\*\*Estimated total: [A-Z]{3} \d+(\.\d{2})?\*\*`

### 07-prep-schedule.md
- owner: prep-scheduler
- sources: optional
- sections: Summary | Batch-cooking sessions | Daily schedule | Daily active time | Storage & food safety | Assumptions | Sources
- must_match: `^\| *Day *\| *Active min *\| *Limit *\| *OK *\|`

### 08-diet-compliance.md
- owner: diet-compliance-reviewer
- sources: required
- sections: Summary | Guidelines applied | Review | Verdict | Assumptions | Sources
- must_match: `^\*\*Verdict: (COMPLIANT|ISSUES)\*\*`

### 09-budget.md
- owner: budget-aggregator
- sources: optional
- sections: Summary | Totals | Cost by category | Cost per meal | Savings options | Assumptions | Sources
- must_match: `^\| *Weekly total *\| *[A-Z]{3} \d+(\.\d{2})? *\|`
- must_match: `^\| *Budget *\| *[A-Z]{3} \d+(\.\d{2})? *\|`
- must_match: `^\*\*Within budget: (YES|NO)\*\*`

### 10-validation-report.md
- owner: validator
- sources: required
- sections: Summary | Gate results | Findings | Structural checks | Assumptions | Sources
- must_match: `^\| *Gate *\| *Status *\| *Findings *\| *Responsible *\|`
- must_match: `^VERDICT: (PASS|FAIL G\d(,G\d)*( \[[^\]]+\])?)\s*$`

### 11-weekly-plan.md
- owner: weekly-plan-builder
- sources: required
- sections: Overview | Weekly menu | Daily plans | Recipes | Nutrition | Shopping list | Prep schedule | Budget | Diet & allergy notes | Assumptions | Sources
- must_match: `^### Day 1\b`

### meal-plan.html
- owner: html-builder
- kind: html
- html_sections: overview | weekly-menu | daily-plans | recipes | nutrition | shopping-list | prep-schedule | budget | diet-notes | sources
