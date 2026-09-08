# Tasks 179–202 fix delta (branch `fix/tasks-179-202-gaps`)

## Fixed

- **192 public-profile leak** — `getContributorProfileByUsername` now joins `repos`
  and filters `isPrivate = false OR NULL` on all 4 counts + activity feed.
  Private/orphan repos no longer leak into public profiles.
- **179 intake flood** — `POST /api/webhooks/inbound-email` now rate-limits
  20/min per sender (429) and dedups on org-scoped `sourceMessageId`
  (200 `duplicate` before any LLM call).
- **180/186 tagging** — new `lib/github/ai-labels.ts` owns `devorbit-intake`,
  `ci-failure`/`synthetic`, `devorbit`; both call sites import it. No behavior change.
- **197/198 ROI heuristic** — `HOURS_SAVED_PER_RUN` documented as throughput-KPI-only;
  per-PR savings come from `roi_metrics` via `lib/roi/queries.ts`. No behavior change.

## Evidence

`bun test` (10 files: intake ×4, ci ×2, roi ×3, users-profile): **72 pass, 0 fail.**

## Known pre-existing (not ours, untouched)

- `contributor-stats-api` 4 fails: live-DB drift (`is_sponsored` missing, migration 0080 unapplied).
  Proven identical on stashed baseline.
