---
name: meal-plan-html-theme
description: Reusable HTML rendering rules and the fixed standalone template for meal-plan pages (light/dark, print-friendly, shopping checklist). Use when rendering an approved weekly meal plan to HTML so every run produces the same predictable page structure.
user-invocable: false
---

# Meal-plan HTML theme

This skill renders a weekly meal plan (Markdown, with a fixed `##` structure) as **one standalone HTML file**. The page has the same structure on every run.

## Files
- `assets/template.html`: the page skeleton. It contains:
  - inline CSS with light and dark themes and print styles;
  - a sticky section navigation bar;
  - 10 fixed `<section id="…">` blocks;
  - a small inline script that remembers which shopping items are ticked.
- `references/render-rules.md`: how each plan section maps to a `{{PLACEHOLDER}}`, which markup to use, escaping, and what to leave out.

## How to use
1. Read both files, using the paths relative to this skill directory: `.claude/skills/meal-plan-html-theme/…`.
2. Copy the template verbatim and replace every `{{PLACEHOLDER}}` as described in the mapping table of the render rules.
3. Write the page in a single Write call. The workflow's approval-gate hook allows the write only when the plan has been approved.
4. The coordinator then checks the page with the artifact-validator skill. That check covers the doctype, the title, all 10 section IDs, leftover placeholders, leaked internal file names, external scripts and source links.

## Fixed section IDs (do not change)
`overview`, `weekly-menu`, `daily-plans`, `recipes`, `nutrition`, `shopping-list`, `prep-schedule`, `budget`, `diet-notes`, `sources`
