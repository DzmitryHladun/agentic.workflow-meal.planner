# Render rules: meal-plan HTML

These rules make the HTML output **predictable**: the same weekly plan always renders with the same structure.

## Global
- Start from `assets/template.html` **verbatim**. Replace only the `{{PLACEHOLDERS}}`.
  - Do not add, remove or reorder `<section>` elements, their `id`s or the nav links.
  - Do not change the CSS or the script.
- Leave no `{{…}}` in the output.
- Do not reference external scripts, stylesheets or fonts. The page must be standalone and work offline. Links to sources are fine.
- HTML-escape every piece of text taken from the plan: `&` → `&amp;`, `<` → `&lt;`, `>` → `&gt;`, `"` → `&quot;` in attributes.
- Every external link gets `target="_blank" rel="noopener"`.
- **Leave out internal workflow details:**
  - no artifact file names (`05-menu.md`, …), no `state.json`, `approval.json` or `events.jsonl`;
  - no agent or gate names (G1…G9), no run IDs.
  The page is for the household.
- Money: keep the plan's format, `EUR 112.40`. Numbers in tables use `class="num"` cells.
- `{{LANG}}`: `en` unless the plan is written in another language.

## Placeholder mapping (weekly-plan section → placeholder)

| Placeholder | Source in 11-weekly-plan.md | Markup |
|---|---|---|
| `{{TITLE}}` | — | `Meal plan · <period, e.g. 19–25 Oct 2026>` |
| `{{SUBTITLE}}` | Overview, first sentence | Plain text: household and location |
| `{{STATS_HTML}}` | Overview + Budget + Nutrition | Exactly 4 `<div class="stat"><div class="label">…</div><div class="value">…</div></div>`, in this order: **Days**, **People**, **Grocery total** (with ` / budget`), **Avg kcal/day** (the first person's average; append "+n more" if there are others) |
| `{{OVERVIEW_HTML}}` | `## Overview` | Paragraphs and `<ul>`. Highlights go in a `<div class="callout">`. |
| `{{WEEKLY_MENU_HTML}}` | `## Weekly menu` | One `<div class="table-wrap"><table>`, with the first column Day and one column per meal |
| `{{DAILY_PLANS_HTML}}` | `## Daily plans` | One `<article class="card">` per day: `<h3>Day N — Weekday date</h3>`, a `<ul>` of meals (dish, then portions per person), a prep line with active minutes, and a kcal line per person with `<span class="badge">` (use `badge warn` if \|deviation\| > 5%) |
| `{{RECIPES_HTML}}` | `## Recipes` | One `<details class="recipe">` per recipe. The `<summary>` holds the name plus `<span class="meta">active X min · total Y min · serves Z</span>`. The `.body` holds the ingredients `<ul>`, method `<ol>`, swaps in a `<div class="callout warn">`, and a source link |
| `{{NUTRITION_HTML}}` | `## Nutrition` | A table, plus a short paragraph |
| `{{SHOPPING_LIST_HTML}}` | `## Shopping list` | Per aisle: `<h3>Aisle</h3><ul class="checklist">` with `<li><label><input type="checkbox"> <span>Item — qty</span> <span class="badge">EUR x</span></label></li>`. End with `<p><strong>Estimated total: …</strong></p>` |
| `{{PREP_SCHEDULE_HTML}}` | `## Prep schedule` | Batch sessions as `.card`, then the daily active-time table |
| `{{BUDGET_HTML}}` | `## Budget` | The totals table. "Within budget" becomes `<span class="badge">Within budget</span>` or `<span class="badge danger">Over budget</span>`. Savings options as `<ul>` |
| `{{DIET_NOTES_HTML}}` | `## Diet & allergy notes` + `## Assumptions` | Allergy and diet notes in a `<div class="callout">`. Medical-diet disclaimer, if present, in `<div class="callout warn">`. Then `<h3>Assumptions</h3><ul>` |
| `{{SOURCES_HTML}}` | `## Sources` | `<ul class="sources">` of links, grouped under `<h3>` (Recipes, Prices, Nutrition & guidelines) |
| `{{FOOTER_TEXT}}` | — | `Generated <YYYY-MM-DD> · Prices are estimates from the linked shops and may change · Nutrition values are approximate.` |
