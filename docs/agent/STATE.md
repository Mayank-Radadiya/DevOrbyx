# State

- **Current phase:** Phase 3 (Stabilize — **paused on Codex usage limit; resets `2026-12-28T14:53:55Z` / 20:23 IST**)
- **Base branch:** `v2.0.0` (`0e3c483` + this state update)
- **Orca Run:** `run_6d30dd0cb7ed`
- **Last updated:** 2026-12-28

## Completed tasks

| Task ID                      | Title                                                                    | Result                                                                                                          |
| ---------------------------- | ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| Phase 0                      | Install agent kit, `.husky/pre-push` guard, `AGENTS.md`, `v2.0.0` branch | Committed & pushed (`c5c4393b`); redundant `devorbyx-agent-kit/` verified & removed                             |
| `task_80326e3280b6`          | AUDIT-FE: Frontend & UX Audit (read-only)                                | Succeeded (`ctx_b0353429cdf5`)                                                                                  |
| `task_7b29a9af2db5`          | AUDIT-BE: Backend, DB, Auth & Infra Audit (read-only)                    | Succeeded (`ctx_c4b30c2bf869`)                                                                                  |
| Phase 2                      | Write & get owner approval for `PLAN.md` (with changes)                  | Approved & committed (`12c0136`)                                                                                |
| `task_8b2e8bea04f2` (P0-04b) | Auth & schema helper coverage inventory (149 routes + 6 actions)         | Succeeded (`ctx_adc2a0eafe01`) — added `P0-11`..`P0-16` to `PLAN.md`                                            |
| `task_321aae7d53eb` (P0-01)  | Sync `bun.lock`, pin `@types/bun`, split CI jobs                         | **Merged PR #51** (`a1599b7e`) via one-time owner exception; worker dispatch `ctx_68be696d8f61` cleanly stopped |

## PR #51 final CI breakdown (run `52288835288` — completed)

- `build`: **PASS**
- `typecheck`: **PASS** (1m23s)
- `docs-links`: **PASS** (35s)
- `Database Schema Integrity`: **PASS** (1m2s)
- `lint`: **FAIL** — only 1 unformatted file: `docs/superpowers/plans/2026-09-28-landing-redesign.md` (`prettier --write`); ESLint & Ruff step passed!
- `test`: **FAIL** — all JS/TS suites passed; only `@devorbyx/api#test` failed with 10 pytest collection errors due to missing `langchain_text_splitters` module (`ModuleNotFoundError: No module named 'langchain_text_splitters'`).

## In-flight tasks

| Task ID                                                                      | Title | Branch | Worker | Dispatch ID | PR  | Status |
| ---------------------------------------------------------------------------- | ----- | ------ | ------ | ----------- | --- | ------ |
| (none — waiting for Codex limit reset at `2026-12-28T14:53:55Z` / 20:23 IST) |       |        |        |             |     |        |

## Next action

After Codex limit resets at `2026-12-28T14:53:55Z` (20:23 IST), dispatch in parallel (max 2 Codex workers, fresh `worker-1` & `worker-2` worktrees; do NOT pass `--delete-branch` on `gh pr merge` when reusing worktrees):

1. `P0-02`: Format `docs/superpowers/plans/2026-09-28-landing-redesign.md` and add/resolve missing `langchain-text-splitters` in `apps/api/pyproject.toml` + `uv.lock` (check first if repo intends `langchain-text-splitters` or an in-repo splitter). -> **turns ALL 6 CI jobs green!**
2. `P0-03`: Fix `pr.yml`/`e2e.yml` triggers for `v2.0.0`, fix `secrets.*`-in-`if:` errors in `gke-deploy.yml`/`production-deploy.yml`, and make all deploy workflows manual-only (`workflow_dispatch`).
3. Then P0 security fixes (`P0-11`..`P0-16`, `P0-05`..`P0-10`), each with a failing-before-fix test.

## Phase 4/5 UI follow-up

- PR #54 retires direct member creation. `apps/web/src/components/orgs/invite-member-dialog.tsx:176` posts to `/api/orgs/[orgId]/members` in direct mode. `apps/web/src/components/orgs/members-table.tsx:310` uses that default. Switch the members table to the email invitation flow used by `apps/web/src/components/team/pending-invites-list.tsx:116`.
