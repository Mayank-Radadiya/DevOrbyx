# EPIC-7 Part A — Cleanup Report

**Date:** 2026-08-23 · **Branch:** `feat/epic-7-workflow-guardrails-execution`
**Scope:** EPIC-7-AUDIT.md Part 1 findings (20 items). Part B (Tasks 67–101) tracked separately in `EPIC-7-BUILD-REPORT.md`.

## Verification (final state)

| Check             | Result            |
| ----------------- | ----------------- |
| `turbo build`     | 2/2 pass          |
| `turbo typecheck` | 5/5 pass          |
| `turbo lint`      | 6/6 pass          |
| pytest (apps/api) | 312 passed        |
| bun test (web)    | 917 pass / 0 fail |

## Applied as written

| #   | Action                                                                                                                                                                                                                                                                                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Deleted dead parallel tree `apps/api/src/` (20 files); removed the two parity-test functions (`test_temporal_ingestion.py`, `test_incremental_ingestion.py`); pyproject wheel `packages=["app"]`, isort first-party `["app"]`.                                                                                             |
| 2   | Deleted twin `app/ai/context_assembler.py` + its test; canonical `app/services/context_assembler.py` kept. `tiktoken` had zero refs outside the twin → removed (A17).                                                                                                                                                      |
| 3   | Replaced 298-line custom toast with sonner-backed shim in `components/ui/toast.tsx` keeping `toastManager.add({title,description,type})`; deleted never-produced-to AnchoredToastProvider; all 18 consumer files / 73 call sites untouched.                                                                                |
| 4   | Deleted workspace package `packages/contracts/` (zero importers repo-wide).                                                                                                                                                                                                                                                |
| 5   | Merged twin invite dialogs into one parameterized `orgs/invite-member-dialog.tsx` (`mode: "direct"\|"email"`); deleted `team/invite-member-dialog.tsx`; repointed pending-invites-list + tests. Escalation defenses preserved both modes.                                                                                  |
| 8   | Emptied 9 re-export barrels to zero bytes (services/schemas/ingestion/workflows/activities/security/workers/retrieval/routers). Verified zero barrel-style imports repo-wide pre-delete.                                                                                                                                   |
| 10  | Deleted `infra/doppler/`, `doppler.yaml`, `doppler-setup.sh`; stripped runtime Doppler surface (configs/env.ts zod lines, api config fields, health blocks ×2, root script, README mentions). Vault remains sole secret backend.                                                                                           |
| 11  | `extractOrgId` reduced to params-only resolution (sync/Promise/array-aware, fail-closed null); header/query/body fallbacks deleted; tests rewritten for params-only contract.                                                                                                                                              |
| 12  | Fixed sole consumer `app/activities/ingestion.py` → direct `app.ingestion.chunker/embedder` imports; deleted `services/{doc_parser,chunker,embedder}.py` shims.                                                                                                                                                            |
| 14  | Trimmed `shared-types` index: removed `UserRole` + 6 `validate*` helpers. Kept RunStatus/AgentEvent/SSEMessage/plan-family schemas — live users or Epic 7 wire contracts (Part B Stages 1–10). Sole caller of deleted helpers (`packages/db/tests/db.test.ts`) repointed to `PlanPayloadSchema.parse`.                     |
| 17  | `formatRelativeTime` dedupe: kept `lib/utils/time.ts` superset; `date-utils.ts` now re-exports it.                                                                                                                                                                                                                         |
| 18  | Dead exports: ease.ts 4 constants, secrets.ts 2 wrapper getters, motion InfiniteGrid demo component, `ui/infinite-grid-integration.tsx` wrapper (3 pages repointed to `@/components/motion/*`), `layout/notification-bell.tsx` shim (header/mobile-nav/tests repointed to `@/components/notifications/notification-bell`). |
| 16  | Deleted `infra/temporal/worker.ts` (`runWorker` never called) + root `@temporalio/activity` devDep. **Trio kept** — see corrections below.                                                                                                                                                                                 |
| 20  | Removed turbo `sync` task; deleted `packages/configs/src/index.ts` + `"."` export-map entry (bare-package imports were zero; subpath exports kept).                                                                                                                                                                        |

## Investigate-before-acting resolutions

### #6 secret-scanner / redactor — **Case 2: scanner is the LIVE engine; audit's premise false**

Evidence: `infra/docker-compose.yml:163` bind-mounts `app/security/scanner.py:/app/scanner.py` into the LiteLLM container; `infra/litellm_hooks.py:71-86` imports `redact_sensitive_data` via 3-way fallback; `SecretRedactionHook._redact_text` calls it. No inline duplicate detection exists in the hook.
Action: deleted only `app/services/redactor.py` (21-line pure re-export of scanner, zero prod callers). **scanner.py + tests/security/test_scanner.py KEPT** (71 tests pass).

### #7 drizzle-zod block — **Case A: wired in (completes Task 33), nothing deleted**

RBAC was hand-rolled (`rbac.ts` cast `membership?.role as OrgRole`). Wired `orgRoleZodSchema.safeParse` (exported from schema.ts:1344) into `getUserOrgRole` — fail-closed boundary validation, type-safe end-to-end per Task 33 intent. Block + `drizzle-zod` dep KEPT (tests import generated schemas).

### #9 PgBouncer — **kept; compose-internal wiring done; host defaults reverted**

Done: litellm service now connects via `pgbouncer:6432` (+ `depends_on: healthy`); verified `prepare:false` already present (packages/db/src/index.ts:14) and `statement_cache_size=0` on both asyncpg pools (database.py:35, litellm_hooks.py:229). Smoke test through :6432 passed (asyncpg + postgres.js).
Reverted: host-side default URLs back to `:5432` — this machine runs TWO Postgres servers (host brew pg = canonical data incl. uncommitted WIP migrations; docker pg = stale; host pg binds loopback-only so pgbouncer cannot front it without config changes outside this repo). Full host-side repoint deferred until dev converges on a single canonical DB. Pooling blocker stays closed where services are actually containerized (compose network).

### #13 six tables — kept unchanged (Epic 7 prerequisites; Part B builds their readers/writers).

## Audit corrections (false positives / overstated)

1. **#15 validations dead exports — ALIVE, not deleted.** webhook.ts fully consumed (dispatch, dialog, list, deliveries route, webhooks route/page, tests); chatRequestSchema (chat route), userPreferences (prefs UI + tests), updateUserProfileSchema (profile route), GUARDRAIL_LOG_SEVERITIES family (query builder + guardrails-validation tests + 4 API routes/UI). Deletion would break ~15 files.
2. **#16 temporal trio — cannot collapse to one file.** `runner.ts` IS the smoke path (`temporal:verify` → verify-temporal.sh → runner.ts); Temporal worker sandbox bundling requires workflows separate from runner, activities importable by both.
3. **#20 PORT_AGENT — ALIVE, kept.** Read by `apps/web/src/lib/chat/rag.ts:35-36` for the FastAPI URL; also configs/env.ts:19, api config.py:18, .env.example:51.
4. **Deps list correction:** `drizzle-zod` NOT removable (#7 resolution above). Everything else in the audit's removable list confirmed and removed.

## Dependencies removed

npm (web): `@radix-ui/react-dialog`, `@radix-ui/react-dropdown-menu`, `@radix-ui/react-slot`, `postgres` (client lives in packages/db), `js-yaml` + `@types/js-yaml`, `drizzle-kit` dup · npm (root): `@temporalio/activity` · pip: `tiktoken` (urllib3 pruned transitively) · workspace: `packages/contracts` gone.

Net: ≈ −3,000 lines, −8 npm deps + 1 pip dep − 1 workspace package.

## Addendum — post-commit test failures (investigated, not caused by cleanup)

After commit `9122476`, `tests/sign-in.test.ts` shows 2 failures ("component suspended while responding to synchronous input"). Root cause: working-tree WIP rewrote `src/app/sign-in/page.tsx` into an async server component (`InviteAcceptancePage`: `await db.select()` + `getServerSession()`); `renderToString` on it suspends awaiting a real DB. HEAD's committed page is the client sign-in card the test asserts against. Evidence: `git show HEAD:apps/web/src/app/sign-in/page.tsx` = client component with all asserted strings; failure appeared only after the WIP edit (suite was 917/0 at commit). Unrelated to cleanup; resolves when the invite-page refactor lands (test will need matching update).
