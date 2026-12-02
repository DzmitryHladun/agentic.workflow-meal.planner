# Requirements checklist (coordinator)

Compare the request in `input.md` against this list **before** running requirements-formalizer.

- **Critical (C)** fields must be known or explicitly confirmed by the user. Ask for any that are missing.
- **Defaultable (D)** fields can use the default shown. Mention the default in the questions so the user can override it, but do not block on them.

| # | Field | Type | Default if not given | Question / options to offer |
|---|---|---|---|---|
| 1 | People, ages and sex | C | — | "Who is eating? (number of adults and children, with children's ages)" |
| 2 | Allergies or intolerances, per person | C | — (ask explicitly; "none" must be confirmed) | Options: None · Nuts · Gluten · Dairy · Other… |
| 3 | Diet per person (vegetarian, vegan, halal, pescatarian, none) | C | none | Options listing common diets, multi-select |
| 4 | Medical or therapeutic diet (diabetes, celiac, hypertension, pregnancy…) | C | none | Options: None · Type 2 diabetes · Celiac · Low-sodium · Other… |
| 5 | Weekly grocery budget **and currency** | C | — | Options: offer 3 budget bands for the household size in the local currency, plus Other |
| 6 | Location (city or country) for prices and shops | C | — | Free text via Other; offer the likely city if it is mentioned |
| 7 | Plan length and start date | D | 7 days starting next Monday | Options: 7 days from next Monday (Recommended) · 5 weekdays · Other |
| 8 | Meals per day and who eats them at home | D | Breakfast, lunch and dinner for everyone | Options: B+L+D · L+D · Dinner only · Other |
| 9 | Weekday and weekend active cooking-time limits | D | 30 min weekdays / 60 min weekends | Options: 20/45 · 30/60 (Recommended) · 45/90 |
| 10 | Batch cooking and leftovers OK? | D | Yes: one batch session on Sunday, leftovers allowed | Options: Yes, Sunday batch (Recommended) · Leftovers only · Cook fresh daily |
| 11 | Cuisine preferences and dislikes | D | Varied, family-friendly | Free text |
| 12 | Goals (maintain, lose or gain weight, high protein) per adult | D | maintain | Options |
| 13 | Activity level per adult | D | light (desk job) | Options: sedentary · light · moderate · active |
| 14 | Weight and height per adult | D | WHO/EU reference values (stated as an assumption) | Ask only if the goal is lose or gain |
| 15 | Calorie tracking wanted? | D | yes | Ask only if the user hints that they don't want it |
| 16 | Kitchen equipment limits | D | Standard hob and oven | Ask only if hinted |

## Asking rules
- Use **AskUserQuestion** with at most 4 questions per call; use a second call if needed. Put the recommended or default option first and label it "(Recommended)". The user can always answer "Other".
- Ask once and in one batch. Do not drip-feed questions.
- Record every question and answer **verbatim** in `runs/<id>/input.md` under `## Clarifications`, as `- Q: … — A: …`.
- If the user declines to answer a critical field, use a conservative choice (e.g. treat allergies as "none stated", never assume an allergy is absent if it was hinted at) and record it as an assumption.
