# Decisions

| Date       | Decision                                                               | Rationale                                                                                                                               |
| ---------- | ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-12-28 | Wire `scripts/agent/git-hooks/pre-push` from `.husky/pre-push`         | Repo sets `core.hooksPath=.husky/_`; calling the guard script from Husky preserves stdin and enforces branch protection for every push. |
| 2026-12-28 | Keep existing `AGENTS.md` repo conventions section alongside kit rules | `AGENTS.md` already pointed to `docs/agents/{issue-tracker,triage-labels,domain}.md`. Merged instead of overwriting.                    |
| 2026-12-28 | Leave `devorbyx-agent-kit/` untracked and uncommitted                  | Avoiding accidental deletion of the owner's unpacked kit folder until confirmed; only installed copies in repo paths are committed.     |
| 2026-12-28 | Warn instead of fail on missing `node_modules` in `.husky/pre-push`    | Prevents blocking setup/docs pushes when local deps are not installed; push-guard checks still hard-fail.                               |
