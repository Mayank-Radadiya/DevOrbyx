---
name: review-pr
description: Read-only review of a PR into v2.0.0. Use when asked to review changes you did not write.
---

Do not edit files and do not run builds or tests. Read `gh pr diff <number>` and the surrounding code.

Check in this order:
1. Does it meet every acceptance criterion in the task?
2. What existing behaviour could it break? Follow the callers.
3. Authorization, input validation, secrets and injection.
4. Data safety: migrations, race conditions, unhandled failures.
5. Tests: do they fail without the change? Was any test or check weakened?
6. Performance: N+1 queries, unbounded lists, large client bundles.
7. Scope, design tokens and code rules from AGENTS.md.

For each finding give: blocking or minor, file and line, and a concrete way it fails. If there is nothing blocking, say so and list what you could not verify.
