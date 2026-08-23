# EPIC 7 BUILD REPORT

**Branch:** `feat/epic-7-workflow-guardrails-execution`
**Scope:** Tasks 67–101 (Epic 7: Workflow, Guardrails & Execution), built stage-by-stage per `docs/superpowers/plans/2026-08-23-epic7-cleanup-and-build.md`.
**Method:** every stage built to acceptance criteria, then live-verified against real infrastructure (Temporal workflow, LiteLLM proxy with a working LLM, Docker Postgres/PgBouncer) before commit.

Live-verify environment (kept running across stages): infra compose (postgres/pgvector :5432 host + docker set, pgbouncer :6432, litellm :4000, redis :6379, temporal :7233, temporal-ui), Python ingestion worker (`apps/api`, registers RunWorkflow + activities, `RUN_PLAN_MODEL=gemini-3.7-flash`), Next.js dev server (:3000). Auth for API calls via seeded PAT (`Authorization: Bearer do_pat_liveverify_stage1`) — maintainer of fixture org/repo. Note: only the gemini model group has a valid upstream key in this environment; OpenAI/Anthropic/openrouter keys are dead (401/429).

---

## Stage 1 — Plan generation & approval (Tasks 67–71)

**Commit:** `4af7c64` "feat(epic7): Stage 1 - plan generation, RunWorkflow, approval APIs + review UI (Tasks 67–71)" — 19 files, +2421.

### Built

| Layer      | Files                                                                                                                                      | What                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Contract   | `packages/shared-types/src/index.ts`                                                                                                       | `PlanPayloadSchema` extended with Task 67 fields: `testingStrategy` (default ""), `estimatedTotalFiles`/`estimatedTotalLines` (int ≥0, default 0) — defaults keep legacy plans parseable                                                                                                                                                                                                                                   |
| Schema     | `apps/api/app/schemas/run.py`                                                                                                              | `RunWorkflowInput` dataclass, `WorkPlanResult`/`WorkPlanStep`/`WorkPlanRiskAssessment` pydantic models w/ `to_camel_payload()` matching the camelCase shared-types contract                                                                                                                                                                                                                                                |
| Service    | `apps/api/app/services/plan_generator.py`                                                                                                  | Task 67 plan generation: structured-output LLM call through LiteLLM proxy (`response_format: json_schema`, temp 0.2, `/chat/completions` → `/v1/chat/completions` fallback, retries); **never raises** — deterministic `create_safe_fallback_plan()` on total failure; system prompt mandates always-populated testing strategy + estimates                                                                                |
| Activities | `apps/api/app/activities/run_planning.py`                                                                                                  | `update_run_status_activity`; `generate_work_plan_activity` (persists `runs.plan` jsonb + `model_name`, writes `agent_event_logs(plan_generated)` + `run_snapshots` row capturing full prompts/model params/raw response); `regenerate_work_plan_activity` (steering instruction + previous summary → regenerated plan, appends `runs.plan_edit_history` item). asyncpg jsonb-as-string handling (`json.loads` when `str`) |
| Workflow   | `apps/api/app/workflows/run_workflow.py`                                                                                                   | Python Temporal `RunWorkflow` (id `run-{runId}`, task queue `devorbyx-ingestion-queue`): status transitions queued→plan_generating→awaiting_approval; signals `approve(user_id)` / `reject(user_id, reason)` first-wins; signal `edit_plan(instruction, user_id)` regenerates while undecided; terminal approved/rejected. Gate A insertion point stubbed for Stage 3                                                      |
| Worker     | `apps/api/app/workers/ingestion_worker.py`                                                                                                 | RunWorkflow + 3 new activities registered on existing worker                                                                                                                                                                                                                                                                                                                                                               |
| Web client | `apps/web/src/lib/temporal.ts`                                                                                                             | `startRunWorkflow()`, `signalRunWorkflow(runId, name, ...args)` (multi-arg via `args=[...]` per SDK signature)                                                                                                                                                                                                                                                                                                             |
| Validation | `apps/web/src/lib/validations/run.ts`                                                                                                      | `createRunSchema`, `planEditSchema`, `rejectRunSchema`                                                                                                                                                                                                                                                                                                                                                                     |
| Routes     | `.../repos/[repoId]/runs/route.ts` (+5 subroutes)                                                                                          | POST create run (row status `queued` + start workflow + persist `temporalWorkflowId`); GET list; GET detail; POST approve / reject (Maintainer+, 409 unless `awaiting_approval`, DB state + Temporal signal); POST plan/edit steering (Contributor+, 202 async regeneration)                                                                                                                                               |
| UI         | `dashboard/[slug]/repos/[repoId]/runs/page.tsx`, `.../runs/[runId]/page.tsx`, `components/repos/runs-list-view.tsx`, `run-review-view.tsx` | Task 71 review UI: start-run form, runs list, plan display (steps/files/testing strategy/estimates/confidence), approve/reject buttons, steer textarea, edit history                                                                                                                                                                                                                                                       |

### Unit tests

`apps/api/tests/test_run_workflow.py` — 8 tests (workflow env + activity mocks): happy-path approve, reject w/ reason, steering-regenerates-before-decision, first-signal-wins, missing-run ApplicationError propagation (cause-chain assert), input coercion snake/camel, status-update missing row raises, activity persistence + testingStrategy backfill. **Full suite: 320 passed** (312 baseline + 8).

### Live verification (real infra, real LLM)

Run `487a7320-b3c4-48df-a2c9-192f8fbaccdc`:

1. Status path `queued → plan_generating → awaiting_approval` observed in Postgres.
2. **Real LLM plan** (gemini-3.7-flash via litellm json_schema): 3 steps with files[], confidence 0.85, riskAssessment populated, testingStrategy populated, estimates present; `model_name='gemini-3.7-flash'` (not fallback).
3. Steering: POST plan/edit → `{success:true,regenerating:true}`; `plan_edit_history` 0→1 within ~10s; regenerated summary honors instruction ("without modifying CI workflows…"); still `awaiting_approval`.
4. Approve endpoint → `{success:true,status:approved}`; DB `approved_by_user_id` set; Temporal workflow completed cleanly (worker log shows the full sequence, no errors).
5. `agent_event_logs`: both `plan_generated` and `plan_regenerated` rows with non-null `actor_id`; `run_snapshots`: 2 rows persisted for the run.

### Bugs found & fixed during live verify

- `_fetch_repo_context` selected nonexistent `repos.description` → removed.
- `RUN_PLAN_MODEL` env was silently ignored (undeclared Settings field) → declared in `app/core/config.py`.
- `regenerate_work_plan_activity` crashed on asyncpg's string-encoded jsonb → `json.loads` guard.

---

## Stage 2 — Guardrail configuration (Tasks 72–74) — commit `c5bdcc6`

| Layer       | What was built                                                                                                                                                                                                                                                                                                                                            |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Validations | `apps/web/src/lib/validations/repo-guardrails.ts` — hand-rolled `isValidGlobPattern()` (length cap, balanced `{}`/`[]`/`()` via stack scan, empty-alternative + `,,` + double-slash rejection), `createNoGoZoneSchema`, `upsertBlastRadiusSchema` (at-least-one-limit refine). Deliberately distinct from the unrelated org-level `guardrail.ts` feature. |
| API         | Repo-scoped routes under `api/orgs/[orgId]/repos/[repoId]/settings/`: `no-go-zones/route.ts` (GET viewer / POST maintainer, unique-violation → 409), `no-go-zones/[zoneId]/route.ts` (DELETE maintainer, zone-in-repo guard), `blast-radius/route.ts` (GET viewer / PUT maintainer update-or-insert upsert). All withRole-gated + audit-logged.           |
| UI          | `dashboard/[slug]/repos/[repoId]/settings/guardrails/page.tsx` server page + `guardrails-config-view.tsx` client comp: zones list/add/delete, blast-radius two-limit form; owner/maintainer gating.                                                                                                                                                       |

**Unit tests:** `tests/repo-guardrails.test.ts` 8/8 (valid globs, unbalanced braces, empty alternatives, schema rejects); full web suite 923 pass / 2 fail (only pre-existing user-WIP sign-in fails).

**Live verification (curl, PAT header):** GET zones empty → POST `infra/migrations/**` 201 → duplicate POST **409** ("pattern already exists") → bad glob `src/[(` 400 field error → DELETE 200 → list confirmed empty → PUT blast-radius insert 200 → PUT update 200 same row id w/ bumped updatedAt → GET returns latest.

**Bug found & fixed live:** drizzle-orm wraps driver errors so constraint name sits on `err.cause`; original single-level message check missed it and `withRole`'s blanket catch converted it into a misleading 403. Catch now walks the cause chain before rethrowing.

**Note:** glob validation is a sanity check only (balanced/empty-alt syntax), not full POSIX semantics — Gate A's Python matcher re-validates patterns at plan-check time (Stage 3). No new deps added for this.
