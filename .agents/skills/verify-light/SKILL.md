---
name: verify-light
description: Verify a change on this 8 GB Mac without a full build or test suite. Use before opening or updating a PR.
---

1. List changed files: `git diff --name-only origin/v2.0.0...HEAD`.
2. Through `scripts/agent/light.sh`, using the commands in AGENTS.md: lint the changed files, run the tests that cover them, then type-check once.
3. Push and open the PR into `v2.0.0`.
4. Watch CI with `gh pr checks <number> --watch`. It runs the build and full tests.
5. On failure read `gh run view <run-id> --log-failed`, fix the cause, push again.
6. Report each command and its result. A check you did not run is "not run", never "passed".
