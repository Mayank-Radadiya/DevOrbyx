---
name: ui-quality
description: Build or redesign a screen or component to the project design system. Use for any UI change.
---

1. Read `docs/DESIGN.md` and the existing shared components. Reuse before creating.
2. Write down what the screen is for and its one primary action. Order the layout around that.
3. Implement with tokens only, including loading, empty, error and success states.
4. Keep behaviour identical in a redesign. List anything that looks broken instead of changing it silently.
5. Go through the checklist at the end of `docs/DESIGN.md` and report each item.
6. Add or update a smoke test that saves a screenshot in CI, so it can be reviewed without a local browser.
