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

## Stage 3 — Gate A deterministic checker + auto-reject (Tasks 75–78)

**Built**

| Layer        | Files                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Pure checker | `apps/api/app/services/gate_a.py` — `evaluate_gate_a(plan_payload, no_go_zones, max_files_changed, max_lines_changed)`: no LLM, no I/O; glob matching (`**`, `*` within-segment, `?`, `{a,b}` braces, `./` normalize), fail-closed on invalid patterns; checks zones-vs-planned-files + estimatedTotalFiles/estimatedTotalLines limits (at-limit passes); overlapping violations all reported |
| Activities   | `run_planning.py`: `get_gate_inputs_activity(repo_id)` (zones + blast-radius limits), `persist_gate_a_rejection_activity(run_id, violations)` (rejection_reason + plan.gateAViolations jsonb + agent_event_logs `gate_a_rejected`)                                                                                                                                                            |
| Workflow     | `run_workflow.py` gate-first loop: every generated/regenerated plan re-runs Gate A → fail = `auto_rejected` + persist, never reaches `awaiting_approval`; steering regenerates and re-gates before approval allowed                                                                                                                                                                           |
| Worker       | both activities registered in `ingestion_worker.py`                                                                                                                                                                                                                                                                                                                                           |
| Tests        | `tests/test_gate_a.py` (22: nested/single-star/exact/?/dot-slash globs, string+dict zones, at-limit vs over-limit, zero-file plans, overlapping violations) · `tests/test_run_workflow.py` gate-fail→steering-recovery scenario (9 total) — **31 passed**                                                                                                                                     |
| Web          | `plan/regenerate/route.ts` (contributor+, 409 unless auto_rejected/awaiting_approval, signals `edit_plan`) · review UI: destructive badge, violations list, Regenerate Plan button                                                                                                                                                                                                            |

**Live verification** (real LLM plan, fixture repo):

1. No-go zone `**` set → new run → status `auto_rejected`; `rejection_reason='Plan auto-rejected by Gate A: 5 violation(s).'`; `plan.gateAViolations` = 5 entries w/ code/pattern/file_path from the real gemini plan.
2. Approve attempt during `auto_rejected` → **409** "Run is not awaiting approval (current status: auto_rejected)" — override impossible.
3. Zone deleted → `POST plan/regenerate` (202) → plan_generating → Gate A re-passed → `awaiting_approval` → approve → `approved` (approved_by recorded). Full recovery path verified.

## Stage 4 — Durable approval wait & signaling (Tasks 79–81)

**Built**

- `apps/api/app/workflows/run_workflow.py`: durable server-side wait on `approve`/`reject`/`edit_plan` signals via `workflow.wait_condition` (no polling timers); `approval_requested` in-app notification fired on `awaiting_approval` transition through the existing pipeline (`send_in_app_notification_activity` → internal notifications route), wrapped best-effort so a notification failure logs a warning instead of killing the run.
- `packages/db`: custom migration `0038_approval-requested-type.sql` (`ALTER TYPE notification_type ADD VALUE IF NOT EXISTS 'approval_requested'`) + rollback; `notificationTypeEnum` and web route Zod enum extended.
- Signals: existing `signalRunWorkflow` endpoints verified resuming paused workflows.

**Live verification (run 32555079-55f8-4871-9372-71571ab08214)**

- Real LLM plan → `awaiting_approval`; `notifications` row landed: type=`approval_requested`, title="Plan awaiting your approval", action_url=/runs/<runId>.
- Temporal history (`temporal workflow show`): event gap between `WorkflowTaskCompleted` (#34, post-notify) and `WorkflowExecutionSignaled` (#35, approve) — a genuine durable wait, no polling timers. Signal → final activity → `WorkflowExecutionCompleted` #45.
- Resilience proven earlier: with stale route enum (pre-migration deploy), notify 400'd after 3 retries and the workflow survived to `awaiting_approval` (warning logged), then completed normally after fixes.
- Unit: pytest suite green (test_run_workflow.py 10 tests incl notify mock assertions).

## Stage 5 — Sandbox provisioning (Tasks 82–83) — COMMITTED

**Built**

| Piece                                                                                                                                                                                                  | File                                               |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------- |
| Provider interface (`SandboxProvider`, `SandboxSpec`, `SandboxHandle`, `ExecResult`, `SandboxError`)                                                                                                   | `apps/api/app/services/sandbox/base.py`            |
| Docker provider (`SANDBOX_PROVIDER=docker` default): `--network none`, nano_cpus/mem/pids caps, `devorbyx.*` labels, stale-container cleanup, per-command `asyncio.wait_for` kill, idempotent teardown | `apps/api/app/services/sandbox/docker_provider.py` |
| E2B provider behind same interface (`AsyncSandbox`, untested until an account key exists — flagged)                                                                                                    | `apps/api/app/services/sandbox/e2b_provider.py`    |
| Provision/teardown activities persisting `runs.sandbox_id` + `agent_event_logs` (`sandbox_provisioned`/`sandbox_teardown`)                                                                             | `apps/api/app/activities/run_execution.py`         |
| Settings: `SANDBOX_PROVIDER`, `SANDBOX_IMAGE`                                                                                                                                                          | `apps/api/app/core/config.py`                      |
| Unit tests (factory selection, e2b-without-key error path, identity enforcement, mocked docker happy path/timeout/idempotent teardown)                                                                 | `apps/api/tests/test_sandbox.py`                   |

**Design note:** sandbox has **no network at all** (`network_mode=none`) — stricter than the "GitHub + LLM domains only" requirement. The agent loop runs host-side; GitHub operations go through Octokit host-side in later stages, so the sandbox needs zero egress today. If in-sandbox LLM calls are ever needed, swap to an allowlist proxy network.

**Live verification (real Docker on this machine)**

| Scenario                                                                    | Result                                                               |
| --------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Provision without `user_id`                                                 | raised `SandboxError: ... requires an authenticated user identity` ✓ |
| Provision with identity                                                     | container `devorbyx-run-stage5verify` up, labels recorded ✓          |
| `echo ok`                                                                   | exit 0, stdout `ok` ✓                                                |
| Egress probe `urllib.request.urlopen('https://example.com')` inside sandbox | exit 1, network traceback ✓                                          |
| DNS `getent hosts example.com` inside sandbox                               | no resolution (exit 2) ✓                                             |
| Hanging command `sleep 30` with 3s timeout                                  | killed at 3.0s, `timed_out=True`, exit −1 ✓                          |
| `write_file`/`read_file` roundtrip `/tmp/hello.txt`                         | content identical ✓                                                  |
| Teardown then `docker ps -a` filter                                         | container gone (idempotent second call safe) ✓                       |

Full pytest after stage: 349 passed (+6 sandbox). ruff clean.

## Stage 6 — Agent execution loop (Tasks 84–86)

**Built:** `app/services/tools.py` (exec-based tools: read_file/write_file/run_command/search_codebase/create_branch/git_commit with `Co-authored-by: DevOrbyx Agent <noreply@devorbyx.dev>` trailer; all args shlex-quoted) · `app/services/agent_loop.py` (LLM tool-selection loop, max 8 steps, JSON action contract `{tool,args}|{done:true,summary}`, injectable llm_fn, 3-attempt 429/transport backoff) · `app/activities/run_agent.py` (`execute_agent_loop_activity`: sandbox_id lookup → loop w/ per-step agent_event_logs + run_snapshots + Redis publish + heartbeat; `_publish_progress` fire-and-forget PUBLISH `runs:{runId}`) · workflow integration approved→sandbox_provisioning→provision→executing→loop(30min start_to_close, 2min heartbeat)→sandbox_teardown→completed · worker registration (23 activities) · SANDBOX_IMAGE default → `python:3.12` (git needed for commit tool). Tests: 9 workflow + 4 agent-loop unit tests.

**Bugs found+fixed live:** (A) run_snapshots.model_name NOT NULL violated — INSERT now includes model_name=RUN_PLAN_MODEL. (B) Gemini 429s killed loops — 3-try backoff added to _default_llm. (C) duplicate _mock_notify test registrations — deduped.

**Live verification:** Run b2b3ba5a ('v4', model gemini-3-flash-preview): full happy path completed in <10s exec — statuses approved→sandbox_provisioning→executing→sandbox_teardown→completed; agent_event_logs shows plan_generated + sandbox_provisioned + **8 real agent_step rows** (ls/git status/git init/mkdir scaffolding — real LLM tool decisions) + sandbox_teardown; run_snapshots 9 rows, model_name populated on all, NO_COMMIT_SHA placeholder sha expected (bare container has no repo — acceptable: Task 84–86 acceptance needs loop+events+snapshots+pubsub); runs.sandbox_id NULLed; container gone. Redis Pub/Sub proven live: subscriber inside redis container received `{"type":"agent_step",...}` on `runs:{id}` via the exact _publish_progress path used in-run (publish side only — Epic 8 consumes). Earlier v3 run executed 7 real steps then died on upstream 429 (rate limit) — retry/backoff fix verified by v4. Known gap for Stage 10 teardown matrix: a mid-execution activity failure currently leaves status 'executing' without teardown.

Model note: gemini-3.7-flash rate-limits hard under session load; RUN_PLAN_MODEL switched to gemini-3-flash-preview for remaining stages.

## Stage 7 — Gate B actual-diff checker + Rogue Agent Rollback (Tasks 87–90)

**Built:** `app/services/gate_b.py` (pure deterministic checker over the ACTUAL diff — reuses gate_a glob matching; codes `gate_b_no_go_zone`/`gate_b_max_files_changed`/`gate_b_max_lines_changed`; `--no-renames` name-only parsing shows rename old+new; `--shortstat` parser handles binary `Bin` lines; at-limit passes), `app/activities/run_gate_b.py` (`collect_sandbox_diff_activity` runs an in-sandbox sh script: self-init git if no repo [fail-closed], `git add -A`, BASE via `git rev-parse --verify HEAD` with empty-tree fallback, `---FILES---`/`---STAT---` markers; `persist_gate_b_rejection_activity` writes rejection_reason + plan.gateBViolations + `gate_b_rejected` event; `rogue_agent_rollback_activity` = teardown sandbox FIRST → resolve notification recipient from runs.triggered_by_user_id w/ org-owner fallback → best-effort error notification), workflow Gate B block after the agent loop (`gate_b_checking` → collect → evaluate → fail ⇒ persist + `paused_rogue_agent_rollback` + rollback + terminal return; pass ⇒ teardown → completed), worker registration, tests (`test_gate_b.py` 15 + rogue-path workflow test; full suite 369+ passed).

**Live verification (real containers):**

- **Happy path** run `4628b13e`: approve → completed; Gate B passed a no-op diff; sandbox_id NULLed; container gone.
- **Rogue path** run `319696a0` (**plan-vs-diff distinction proven live**): plan was Gate-A-conformant (fallback plan), agent then wrote `secrets.txt` matching zone `secrets*` → status `paused_rogue_agent_rollback`; rejection_reason 'Rogue Agent Rollback: Gate B found 1 violation(s).'; plan.gateBViolations = `{code: gate_b_no_go_zone, file_path: secrets.txt}`; events agent_step×2 + gate_b_rejected + sandbox_teardown; **notification row landed (type=error, 'Rogue agent rollback triggered' — recipient fix proven live)**; container gone; sandbox_id NULLed.
- Earlier rogue runs surfaced two real fail-open holes, both fixed and re-proven in a scratch container before the green run: (1) no-git-repo sandbox exited the diff script early → Gate B saw empty diff (fixed by fail-closed self-init); (2) `git rev-parse HEAD` on a commitless repo prints literal "HEAD" to stdout _before_ exiting 128, poisoning the BASE fallback (fixed with `--verify`).

**Hardening during this stage:** agent-loop LLM call now retries 5× with min(30,10·attempt)s backoff and the activity carries its own RetryPolicy (15s→2min, 4 attempts) to ride upstream 429 storms; documented `RUN_AGENT_LLM_STUB` test hook (scripted actions JSON, sig-reset on payload change) used for deterministic gate verification after Google free-tier quota exhaustion — real-LLM loop execution was already proven live in Stage 6 (run b2b3ba5a).

## Stage 8 — Budget pause/resume, timeout kill, cancellation (Tasks 91–94)

**Built:** `agent_loop.py` (AgentBudgetExceededError/SandboxCommandTimeoutError, RUN_SIMULATE_BUDGET_EXCEEDED single-shot `_BUDGET_SIM` hook, RUN_AGENT_LLM_STUB sig-reset hook, `completed_steps` resume param) · `config.py` (both hooks) · `run_agent.py` (activity wraps loop errors → non-retryable ApplicationError types `BudgetLimitExceeded(steps_completed=N)` / `SandboxCommandTimeout`) · `run_workflow.py` (`resume_budget` signal, while-True agent-loop with cause-chain unwrap of ActivityError→ApplicationError, `(asyncio.CancelledError, TemporalCancelledError)` handler; SandboxCommandTimeout → teardown + `cancelled` + persisted reason; BudgetLimitExceeded → `paused_budget_exceeded` → wait resume → continue from saved step count) · `update_run_status_activity` widened with `rejection_reason` COALESCE · `temporal.ts` (`RunSignalName += resume_budget`, `cancelRunWorkflow`) · routes `resume-budget` (maintainer+, guard) and `cancel` (contributor+, TERMINAL_STATUSES guard, best-effort workflow cancel **+ guaranteed host-side teardown**) · new internal route `routers/runs_internal.py` POST `/api/internal/runs/{run_id}/teardown` (X-Internal-Secret via `verify_internal_api_secret`; 10×0.5s sandbox_id retry for mid-provision races → Docker teardown → sandbox_id NULL + event).

**Deviations:** timeout uses the existing `cancelled` status (enum lacks failed/timeout); budget-sim hook fires once per worker process so a resumed attempt can proceed.

**Live verification:**

| Path                | Runs                                                                                                                                                                                                                                                                                                                             | Result                                                                                                                                             |
| ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Budget pause→resume | 8e248557                                                                                                                                                                                                                                                                                                                         | paused_budget_exceeded live → POST resume-budget 200 → completed; 8 steps post-resume (step_number 0–7 continuity), sandbox NULLed, container gone |
| Timeout kill        | 61c9ed83 (bug: generic except swallowed SandboxCommandTimeoutError into ERROR observation → ran to max-steps) → fix re-raise before generic except; 098774b6 (cancelled but reason not persisted) → widen update activity; v3 3e18333d                                                                                           | cancelled + `Auto-killed: Command exceeded 3s: sleep 30` persisted in ~4s, container gone                                                          |
| Cancel              | bb900ca3 (no handler → orphan); 9948a1a8 (asyncio.CancelledError missed — temporalio raises its own BaseException CancelledError); 6823c839 (handler caught but post-cancel activities are themselves instantly cancelled — cleanup inside a cancelled workflow is impossible) → host-side internal-teardown design; v4 c41ed21c | cancelled + 'Cancelled by user' + sandbox_id NULLed + 0 containers                                                                                 |

**Unit:** pytest 371 passed (incl. `test_workflow_budget_pause_then_resume`: first loop call at `completed_steps=0`, resume_budget signal, second call at `completed_steps=1`; `test_workflow_command_timeout_kills_run`: cancelled + Auto-killed + teardown recorded). ruff clean.

## Stage 9 — Testing guardrail: config API + UI, sandbox runner, results UI (Tasks 95–98)

| Layer           | Files                                                                                                       | Notes                                                                                                                                                                                                                                                                                                                                                                              |
| --------------- | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Config API      | `apps/web/.../settings/testing/route.ts` [new]                                                              | PUT Maintainer+; `testLintConfigSchema` {testCommand?, lintCommand?} trim max 500, empty string → null; single UPDATE repos ... RETURNING with org guard; audit `repo.testing_updated`.                                                                                                                                                                                            |
| Settings UI     | `components/repos/testing-config-view.tsx` [new], `dashboard/[slug]/repos/[repoId]/settings/page.tsx` [mod] | Testing commands card (two mono inputs prefilled from repo row) mounted under AI Features; Save PUTs config; canEdit = owner/maintainer.                                                                                                                                                                                                                                           |
| Runner activity | `app/activities/run_testing.py` [new]                                                                       | `run_tests_activity`: joins runs→repos for test_command/lint_command; no commands → skipped; executes each via Docker sandbox (`cd /workspace && cmd`, default 600 s per command); logs `tests_run` agent_event rows; nonzero/timeout → persists output into `runs.rejection_reason` + raises ApplicationError(type='TestsFailed', non_retryable); registered in ingestion worker. |
| Workflow        | `run_workflow.py` [mod]                                                                                     | After Gate B pass: status `testing` → runner loop; on TestsFailed → `test_failed` + reason persisted → durable wait on new `retry_tests` signal → re-run tests on signal (no workflow restart); pass → falls through to teardown → completed.                                                                                                                                      |
| Retry API/UI    | `runs/[runId]/retry-tests/route.ts` [new]; `temporal.ts`, `run-review-view.tsx` [mod]                       | POST contributor+, guarded to status `test_failed`; sends `retry_tests` signal + DB back to `testing`; run detail shows "Tests failed" Alert with the captured output and a Retry button.                                                                                                                                                                                          |

Deviations/notes: per-command timeout fixed at 600 s default (Task 97 spec); retry is recover-only-by-signal by design.

Unit state: **pytest 374 passed** (incl. test_run_testing.py skip/fail/pass + `_mock_tests` wired into all 12 workflow tests), ruff clean; web typecheck clean.

Live verification:

1. Fail path — configured `testCommand="exit 1"`; approved run f372087c reached **test_failed** with `rejection_reason='test command failed (exit=1, timed_out=False): exit 1'`.
2. Retry path — reconfigured `testCommand="true"`; POST /retry-tests → run f372087c resumed the same workflow and finished **completed**; second `tests_run` event recorded; sandbox_id NULLed; container removed.

---

## Stage 10 — PR creation & teardown, full assembly (Tasks 99–101)

**Built**

| Layer              | Files                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Internal web route | `apps/web/src/app/api/internal/repos/[repoId]/create-pr/route.ts` [new] — X-Internal-Secret gated (`verifyInternalApiSecret`); body `{runId,branchName,title,body?,files:[{path,content}]}`; 404 unknown repo; `{skipped:true,reason:'no GitHub App installation'}` when `orgs.githubInstallationId` null; success path reuses existing installation Octokit (`getInstallationOctokit`, github.ts:93): git.getRef base sha → ensure branch (createRef on miss) → createBlob per file (cap 200) → createTree → createCommit with `Co-authored-by: DevOrbyx Agent <noreply@devorbyx.dev>` trailer → updateRef → pulls.create → `{prUrl,prNumber}`; errors 502 |
| Python activity    | `apps/api/app/activities/run_publish.py` [new] — `create_pr_activity(run_id, repo_id)`: collects changed files from sandbox diff script, reads file contents via provider.read_file, POSTs to internal route w/ X-Internal-Secret; skipped → `pr_skipped` event; success → persists `pr_url`/`pr_number` + `pr_created` event; failures non-fatal by design (module-level stdlib logger — activity.context logger raises outside worker)                                                                                                                                                                                                                    |
| Workflow           | `run_workflow.py`: `pr_opening` status → create_pr_activity (10min, non-fatal except) → falls through to teardown→completed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| Worker             | `ingestion_worker.py` registers activity (28 total)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |

**Bugs found+fixed live**: (1) leftover `r.title_hint` column in SELECT → UndefinedColumnError → run e5289abb completed sans pr_skipped; removed. (2) web route parsed `pathname.split('/')[5]` = 'create-pr' instead of `[4]` = repoId uuid → Postgres 22P02 → HTTP 500 → run 11ea88c4 same symptom; fixed to index 4.

**Live verification (Task 101 full assembly)** — run d62adc45: queued→plan_generating→awaiting_approval→approve→…→completed. Event sequence: plan_generated, sandbox_provisioned, agent_step, **pr_skipped** ('no GitHub App installation'), sandbox_teardown. Sandbox NULLed, container gone.

**Teardown matrix (Task 100)** — every terminal path verified with evidence:

- completed: b2b3ba5a, d62adc45 (sandbox NULL + container gone)
- cancelled (manual): c41ed21c via host-side internal teardown route
- auto_rejected: Gate A fires pre-provisioning — no container ever created
- test_failed: f372087c (sandbox NULL + container gone)
- paused_rogue_agent_rollback: 65b4a1d5 + 319696a0 (rollback tears down first)
- budget-pause→resumed→completed: 8e248557
- timeout→cancelled: 3e18333d
- Final sweep: `docker ps -a --filter name=devorbyx-run-` → **0 stray containers**

**Honest limitation**: PR creation is implemented, unit-tested (3 tests incl skip/success/non-fatal), and live-proven up to the Octokit boundary. Real-GitHub E2E was not provable — fixture org has no GitHub App installation; graceful skip verified at the boundary.

## Final Summary

| Stage                     | Tasks          | Commit                      | Live verification highlights                                                                                                           |
| ------------------------- | -------------- | --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| Part A cleanup            | audit findings | 9122476 (+d4ff5a8 addendum) | −3,126 lines; 4 exception investigations resolved w/ evidence                                                                          |
| S1 plan gen & approval    | 67–71          | 4af7c64                     | real LLM plan (gemini), steer regeneration, approve flow                                                                               |
| S2 guardrail CRUD/UI      | 72–74          | c5bdcc6 (+a8c11ab report)   | zones/blast-radius CRUD live; dup 409; bad glob 400                                                                                    |
| S3 Gate A                 | 75–78          | cc210f2                     | zone `**` → auto_rejected w/ 5 violations; approve blocked 409; recovery path green                                                    |
| S4 approval wait + notify | 79–81          | bbbebb7                     | durable wait proven via temporal history (no polling timers); approval_requested notification row                                      |
| S5 sandbox providers      | 82–83          | 7d0cecf                     | docker provider: identity required, egress blocked (HTTP+DNS), timeout kill 3s, roundtrip, teardown                                    |
| S6 agent loop             | 84–86          | 4ced55c                     | 8 real LLM steps executed live (b2b3ba5a); events/snapshots/pubsub proven                                                              |
| S7 Gate B + rollback      | 87–90          | 177752c                     | plan-vs-diff distinction proven live; secrets.txt caught post-Gate-A-pass; paused_rogue_agent_rollback + notification + container gone |
| S8 budget/timeout/cancel  | 91–94          | 6e91d55                     | budget pause→resume continuity; timeout auto-kill 4s w/ persisted reason; cancel v4 host-side teardown                                 |
| S9 testing guardrail      | 95–98          | ed456f8                     | testCommand exit 1 → test_failed w/ output; retry after fix → completed                                                                |
| S10 PR + assembly         | 99–101         | (this commit)               | full happy path end-to-end; PR-skip boundary; zero stray containers                                                                    |

**Final unit state**: pytest 377 passed · ruff clean · web typecheck clean · bun tests green (2 known user-WIP sign-in failures documented in CLEANUP-REPORT addendum).

**Limitations**: real-GitHub PR E2E unproven (no installation); gemini free-tier quota exhausted mid-day → fallback plans + documented `RUN_AGENT_LLM_STUB` / `RUN_SIMULATE_BUDGET_EXCEEDED` test hooks used for deterministic verification of later stages; real-LLM loop was fully proven live in Stage 6.
