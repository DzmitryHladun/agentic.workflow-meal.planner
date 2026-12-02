---
name: artifact-validator
description: Reusable deterministic structural and citation check for workflow artifacts (front matter, required sections in order, required tables/lines, stale depends_on versions, source links, placeholders, HTML section IDs and internal-name leaks). Use after any agent writes an artifact and before dependent work starts, and inside the validator's gate evaluation.
user-invocable: false
allowed-tools: Bash(node .claude/skills/artifact-validator/scripts/check-artifact.mjs *)
---

# Artifact validator

This is a deterministic check (a script, not an LLM judgement) that every artifact follows the contract in `references/artifact-schemas.md`. The schema file is the single source of truth: agents follow it when they write, and the script parses it when it checks.

## Run
```bash
node .claude/skills/artifact-validator/scripts/check-artifact.mjs runs/<run-id>/artifacts/05-menu.md [more files…]
```
The script prints JSON `{file, ok, errors[], warnings[], meta}` for each file. Exit code `0` means every file passed; `1` means at least one has errors.

## What it checks
**Markdown artifacts**
- Front matter keys: `artifact`, `run_id`, `owner`, `version`, `depends_on`, `status`.
  - `artifact` must equal the file name, `owner` the expected owner, and `run_id` the run directory.
- **Stale inputs:** every `depends_on: [name@version]` must equal the *current* version of that upstream artifact. A downstream artifact built from an outdated input fails.
- A `# Title` and all required `## Sections`, in order and non-empty.
- Required content patterns, such as exact table headers, the `**Estimated total: …**` line and the `VERDICT:` line.
- At least one `http(s)` link in `## Sources` where sources are required. URLs must be well-formed.
- No placeholders: `TODO`, `TBD`, `lorem`, `{{…}}`, `[insert …]`.

**HTML output (`meal-plan.html`)**
- `<!doctype html>`, a `<title>` and all 10 `<section id>` elements.
- No leftover placeholders and no external `<script src>`.
- No internal workflow file names (`NN-name.md`, `state.json`, `approval.json`, `events.jsonl`).
- At least one source link.

## How the workflow uses it
- **Coordinator, after each parallel group:** checks each artifact that state.mjs lists under `needs_check`.
  - `ok` → `state.mjs done <node>`.
  - Errors → re-run that agent once, passing it the errors. If it fails again → `state.mjs fail <node>`.
- **Validator agent:** puts the results for all artifacts in the `## Structural checks` section of the validation report. A structural error fails the related gate, and the owning agent is named as responsible.
- **Coordinator, after html-builder:** checks the final HTML before marking the run done.
