# Design Document & Decision Log: Merge Phase 2 to Main & Git Repository Cleanup

**Date:** 2026-09-07  
**Status:** Approved  
**Author:** Pair Programming Session

---

## 1. Understanding Summary

- **Primary Goal:** Consolidate all completed engineering work across epics and differentiator tasks into `main`, verify system health across all test and typecheck suites, and clean up local and remote git branches.
- **Task 184 Merge:** Incorporate 7 unmerged commits from `feat/task-184-conflict-handoff` into `feat/phase-2-differentiators-chatops-previews`, reconciling schema enums, UI components, worker activities, and renumbering migration `0073` to `0077`.
- **Merge to Main:** Perform a standard `--no-ff` merge commit of `feat/phase-2-differentiators-chatops-previews` into `main`.
- **Quality Gates:** Verify full TypeScript typechecking (`turbo run typecheck`), database migration checks, Bun web tests, Pytest backend tests, and Ruff/ESLint linters on `main` before pushing or deleting anything.
- **Branch Pruning:** Delete all 15 local merged feature/chore branches and unregister the `DevOrbyx-task-184` worktree. Prune the 14 corresponding merged remote branches on `origin`, explicitly keeping `origin/main` and all `origin/dependabot/*` branches intact.

---

## 2. Assumptions

1. Re-sequencing Task 184's migration from `0073` to `0077_run_status_conflict_handoff.sql` (and its rollback SQL and Drizzle `_journal.json`) is required to avoid collision with Phase 2's `0073` through `0076` migrations.
2. The documented Phase 2 skipped blockers in `TASKS-160-201-FINAL-VERIFICATION.md` (PR preview environments, Discord approvals, public claim flow) remain expected skips and do not block the merge.
3. The linked worktree `/Users/aizen/Documents/Coding/DevOrbyx-task-184` can be deleted safely after its untracked plan file is copied into the primary repository.

---

## 3. Decision Log

| #   | Decision                                                           | Alternatives Considered                                                   | Rationale                                                                                                                  |
| --- | ------------------------------------------------------------------ | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Integrate Task 184 first**                                       | Discard Task 184, or leave it isolated                                    | Task 184 contains completed, tested conflict-handoff functionality that belongs in the core platform.                      |
| 2   | **Delete merged remote branches on origin (excluding dependabot)** | Local-only branch deletion, or delete all remote branches unconditionally | Cleans up obsolete remote tracking branches from completed epics without breaking active Dependabot dependency update PRs. |
| 3   | **Standard `--no-ff` merge commit on `main`**                      | Fast-forward merge (`--ff-only`) or squash merge                          | Preserves granular commit history and task lineage while creating a definitive milestone commit on `main`.                 |
| 4   | **Renumber Task 184 migration to 0077**                            | Keep 0073 or re-generate via Drizzle kit                                  | Avoids overwriting `0073_calm_sally_floyd` through `0076_next_colleen_wing` already committed to Phase 2.                  |
| 5   | **Strict verification before any deletion/push**                   | Delete branches immediately after merge                                   | Prevents accidental data loss or pushing broken states to `origin/main`.                                                   |

---

## 4. Detailed Execution Steps

### Step 1: Preserve Plan & Integrate Task 184 into Phase 2

- Copy `/Users/aizen/Documents/Coding/DevOrbyx-task-184/docs/superpowers/plans/2026-09-07-task-184-conflict-handoff.md` to `docs/superpowers/plans/`.
- Merge `feat/task-184-conflict-handoff` into `feat/phase-2-differentiators-chatops-previews`.
- Resolve merge conflicts:
  - Renumber migration `0073_run_status_conflict_handoff.sql` -> `0077_run_status_conflict_handoff.sql`
  - Renumber rollback `rollbacks/0073_run_status_conflict_handoff.down.sql` -> `rollbacks/0077_run_status_conflict_handoff.down.sql`
  - Append index 77 in `packages/db/src/migrations/meta/_journal.json`
  - Include both `paused_awaiting_clarification` and `paused_conflict_handoff` in `packages/db/src/schema.ts`, `packages/shared-types/src/index.ts`, `apps/web/src/lib/runs/status-meta.ts`, and `packages/db/tests/db.test.ts`
  - Register `mark_conflict_handoff` in `apps/api/app/workers/ingestion_worker.py`
  - Integrate `cancelRunWorkflow` in `apps/web/src/lib/temporal.ts`
  - Retain conflict alert in `apps/web/src/components/repos/run-review-view.tsx`
- Commit merge resolution.

### Step 2: Merge Phase 2 into Main

- `git checkout main`
- `git merge --no-ff feat/phase-2-differentiators-chatops-previews -m "feat(core): merge phase-2 differentiator workflows and task-184 conflict handoff"`

### Step 3: Run Full Verification Suite

- `turbo run typecheck`
- `bun run --filter=@devorbyx/db test`
- `bun test --isolate` in `apps/web`
- `pytest apps/api/tests/`
- `ruff check apps/api` && `ruff format --check apps/api`

### Step 4: Push to Origin

- `git push origin main`

### Step 5: Teardown Worktree & Prune Branches

- Remove worktree: `git worktree remove /Users/aizen/Documents/Coding/DevOrbyx-task-184`
- Delete 15 local merged branches (`git branch -d ...`)
- Delete 14 corresponding merged remote branches on `origin` (`git push origin --delete ...`)
