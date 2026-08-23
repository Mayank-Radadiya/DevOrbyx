# EPIC-7 AUDIT REPORT

**Date:** 2026-08-22 · **Scope:** Tasks 67–101 (Epic 7: Workflow, Guardrails & Execution, `task/Task.md:160-230`) + whole-repo over-engineering audit
**Method:** Static verification only. Live verification (triggering gates, inspecting workflow history / sandbox state) was impossible — nothing exists to trigger. Five parallel code hunts, grep-verified, spot-checked by hand.
**Report only. No code or `task/Task.md` changes were made.**

---

## VERDICT UP FRONT

**Epic 7 is not implemented. 0 of 35 tasks done (35/35 checkboxes unchecked at `task/Task.md:162-230`; checkbox state matches reality).**

The entire execution pipeline — plan generation, Gate A, approval wait, sandbox provisioning, agent loop, Gate B, budget/timeout/cancel handling, testing guardrail, PR creation, teardown — does not exist in `apps/api`, `apps/web`, `infra/temporal`, or `services/sse-relay`.

What exists is **schema scaffolding** (tables/enums/columns from earlier epics), **shared types**, and two adjacent features: the LiteLLM budget pre-hook (Epic 6) and org-level "Custom Guardrails" CRUD (earlier epic's feature, NOT Tasks 72–74). These are reusable prerequisites, not Epic 7 deliverables.

---

# PART 1 — REPO OVER-ENGINEERING AUDIT

Whole-tree scan. Exemptions honored: node_modules, .venv, drizzle meta snapshots, lockfiles, graphify-out. Correctness/security/perf out of scope. Ranked biggest cut first. Format: `<tag> <what to cut>. <replacement>. [path]`

1. `delete:` dead parallel Python tree, 20 files / ~336 lines re-exporting `app/`, consumers = 2 parity tests → nothing; fix test imports, drop `"src"` from pyproject. [apps/api/src/]
2. `delete:` dead twin module (220 lines); prod imports the services copy only, sole consumer its own test → delete module + its test + drop `tiktoken` dep with it. [apps/api/app/ai/context_assembler.py]
3. `delete:` 298-line hand-rolled toast system on @base-ui/react while installed `sonner` has zero imports; plus ~75-line anchored-toast manager mounted but never produced-to → use sonner, delete both. [apps/web/src/components/ui/toast.tsx]
4. `yagni:` entire workspace package (~227 lines), zero importers repo-wide (verified 0 refs outside itself) → delete package + workspace ref. [packages/contracts/]
5. `shrink:` twin invite dialogs (~264 + 270 lines, same role-gating/RHF/toast flow) → merge into one parameterized dialog, ~250 saved. [apps/web/src/components/orgs/invite-member-dialog.tsx, apps/web/src/components/team/invite-member-dialog.tsx]
6. `delete:` secret-scanner (305 lines) + redactor with no production caller — reachable only via dead barrels and own test → delete both. [apps/api/app/security/scanner.py, apps/api/app/services/redactor.py]
7. `delete:` Zod insert*/select* block + 25 `*ZodSchema` enums, zero imports anywhere (~186 lines) → delete block, drop `drizzle-zod` dep. [packages/db/src/schema.ts:1343-1528]
8. `yagni:` mega-barrel (127 lines) + 8 more re-export barrels across app packages (~215 combined); all imports direct-module → empty inits. [apps/api/app/*/**init**.py]
9. `native:` pgbouncer compose service + config dir — nothing connects to :6432 (verified 0 code refs; apps use direct 5432) → delete service + dir, ~52 saved. [infra/docker-compose.yml:30-58, infra/pgbouncer/]
10. `yagni:` duplicate secret backend — Doppler envs + setup script duplicating Vault seed data; runtime path Vault-first per configs/secrets → consolidate on Vault, ~149 saved. [infra/doppler/, doppler.yaml, infra/scripts/doppler-setup.sh]
11. `yagni:` over-flexible `extractOrgId` reading header/query/body when every prod route passes `[orgId]` route params → params-only, ~95 incl. self-testing fallbacks. [apps/web/src/lib/api-middlewares.ts:72]
12. `shrink:` re-export shims doc_parser/chunker/embedder duplicating `app/ingestion/*`; sole real consumer 2 lines → fix import site, delete shims, ~75 saved. [apps/api/app/services/{doc_parser,chunker,embedder}.py]
13. `delete:` 6 never-queried tables in schema (`run_snapshots`:384, `no_go_zones`:415, `blast_radius_rules`:441, `budget_caps`:506, `model_configs`:553, `byok_keys`:579) → delete ONLY IF Epic 7 is officially abandoned; these are declared Epic 7 prerequisites, so keep otherwise (~214 lines at stake). [packages/db/src/schema.ts]
14. `delete:` unused shared-types exports (`UserRole`, `RunStatus`, `AgentEvent`, `SSEMessage`, plan/risk schemas, all 6 `validate*` helpers) → trim to actually-imported surface, ~110 saved. [packages/shared-types/src/index.ts]
15. `delete:` dead validation exports (chatMessage/userPreferences/webhook/GUARDRAIL_LOG_SEVERITIES families) across 5 files, ~80 saved. [apps/web/src/lib/validations/*]
16. `delete:` Temporal starter leftovers — `worker.ts` (`runWorker` never called, duplicates runner's `Worker.create`) → delete; remaining hello-world trio kept alive only by smoke script → shrink to one verify script or keep as-is (57 lines). [infra/temporal/]
17. `shrink:` `formatRelativeTime` implemented twice, near-identical → keep one, re-export, ~37 saved. [apps/web/src/lib/date-utils.ts:5, apps/web/src/lib/utils/time.ts:5]
18. `delete:` never-imported demo export `InfiniteGridIntegration` (35) + never-referenced spring/ease constants (25) + unused secret getters (15) + misc wrappers/dead exports (~30) → delete. [apps/web/src/lib/ease.ts, apps/web/src/lib/secrets.ts:13-25, apps/web/src/components/motion/infinite-grid-integration.tsx:177-208, apps/web/src/components/layout/notification-bell.tsx, apps/web/src/components/ui/infinite-grid-integration.tsx]
19. `shrink:` hand-rolled exponential backoff + Retry-After parsing (~170 lines) → optional swap to tenacity (~100 saved) or leave; only worth it if retry logic grows. [apps/api/app/ingestion/embedder.py:196-365]
20. `delete:` root devDep imported by zero files → remove from package.json. [@temporalio/activity] · plus dead `PORT_AGENT=8000` env var (no reader; apps/agent doesn't exist) [.env.example:51, infra/doppler/*.env] · unused `"."` export map entry [packages/configs/src/index.ts] · never-invoked turbo `sync` task [turbo.json:16]

**Deps removable:** npm: `@radix-ui/react-dialog`, `@radix-ui/react-dropdown-menu`, `@radix-ui/react-slot`, `drizzle-zod`, `postgres` (web), `js-yaml` + `@types/js-yaml` (dev; `yaml` pkg is what's used), `drizzle-kit` (redundant dup in web devDeps; owned by packages/db), `@temporalio/activity` (root dev). pip: `tiktoken`. Sonner vs custom toast: one of the two must go.
**Clean (checked, no finding):** routers thin; repo_cloner/diff_sanitizer functional; no ABCs/single-impl interfaces/factories-with-one-product in api; sse-relay minimal stub (62 lines); CI paths exist; redis/vault/temporal services have live consumers; husky active; tsconfig.base extended properly.

**net: ~-2,900 lines, -10 dep entries (-1 workspace package).**

---

# PART 2 — EPIC 7 VERIFICATION (Tasks 67–101)

## Summary Table

Status legend: ✅ done · ⚠️ partial · ❌ not implemented · ❓ unverifiable

| Task | Title                             | Status | Reason                                                                                                                                                                                            |
| ---- | --------------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 67   | AI work plan generation function  | ❌     | No plan-generation fn anywhere; `plan_generating\|files_to_modify\|testing_strategy` greps hit only schema/migrations/shared-types                                                                |
| 68   | Plan generation API endpoint      | ❌     | Routers = search/repos/chunk/embed only; no `/plan` route; no run creation                                                                                                                        |
| 69   | Natural-language plan steering    | ❌     | No `/runs/:runId/plan/edit`; `steering_instruction` grep = schema/types only; `plan_edit_history` never written                                                                                   |
| 70   | Plan approve/reject endpoints     | ❌     | No `/approve` or `/reject` routes; no Temporal signal send anywhere                                                                                                                               |
| 71   | Work Plan review UI               | ❌     | No runs/[runId] page (`find ... -name "*run*"` in dashboard → empty); no `useActionState` in repo                                                                                                 |
| 72   | No-Go Zones CRUD API              | ❌     | No no-go-zones route; table exists but zero readers/writers [packages/db/src/schema.ts:415]                                                                                                       |
| 73   | Blast Radius rules CRUD API       | ❌     | No blast-radius route; table zero readers/writers [packages/db/src/schema.ts:441]                                                                                                                 |
| 74   | No-Go/Blast Radius config UI      | ❌     | Existing guardrails page is a different feature (see Discrepancies #3); repo settings page has no such section                                                                                    |
| 75   | Gate A plan checker function      | ❌     | `gate_a` grep hits only enum defs + db tests; no checker fn                                                                                                                                       |
| 76   | Gate A workflow integration       | ❌     | Only TS workflow = helloWorldWorkflow stub [infra/temporal/workflows.ts:8]; Python workflows = ingestion/triage/pr_review; `auto_rejected` never written                                          |
| 77   | Gate A results display UI         | ❌     | No run detail page to display anything on                                                                                                                                                         |
| 78   | Gate A unit tests                 | ❌     | No gate/plan/run/budget/rollback test files in apps/api/tests                                                                                                                                     |
| 79   | Temporal approval wait step       | ❌     | No `.signal(`/`workflow.condition(` usage in any workflow; temporal.ts has only getHandle calls (:103,:186,:284)                                                                                  |
| 80   | Server actions → Temporal signals | ❌     | Endpoints don't exist; no signal send code                                                                                                                                                        |
| 81   | Approval notification system      | ❌     | Notification infra exists (reusable) but no `approval_requested` producer; string appears only in notification-item.tsx:46 (display) + tests                                                      |
| 82   | Local Docker sandbox fallback     | ❌     | `SANDBOX_PROVIDER` grep = 0 matches repo-wide; no sandbox module                                                                                                                                  |
| 83   | Sandbox provisioning (E2B/Modal)  | ❌     | e2b/modal appear only as pyproject description text; no provisioning/exec/teardown code                                                                                                           |
| 84   | Agent execution loop              | ❌     | No edit loop; `agent_event_logs` writers are LiteLLM hook audit + chat audit, not agent runs                                                                                                      |
| 85   | Agent tool functions              | ❌     | No read_file/write_file/run_command/search_codebase/create_branch/git_commit tools; no Co-authored-by trailer code                                                                                |
| 86   | Sandbox ↔ workflow integration    | ❌     | No Step-4 wiring; `sandbox_id` column exists [:337], never populated                                                                                                                              |
| 87   | Gate B diff checker function      | ❌     | No actual-diff scan vs no-go zones; diff_sanitizer.py is read-path PR-diff cleaning, unrelated                                                                                                    |
| 88   | Gate B workflow integration       | ❌     | No post-execution gate step; `paused_rogue_agent_rollback` never written (enum + test string only)                                                                                                |
| 89   | Rogue Agent Rollback handling     | ❌     | No branch-delete/PR-close/teardown rollback activities                                                                                                                                            |
| 90   | Gate B unit tests                 | ❌     | packages/db/tests/rollback.test.ts = SQL down-migration test, unrelated; no diff-checker tests                                                                                                    |
| 91   | Budget-exceeded pause handler     | ❌     | Workflow-side handler absent. Pre-hook half EXISTS from Epic 6: BudgetLimitExceededException + check_budget_cap reading budget_caps [infra/litellm_hooks.py:53,384]; current_spend updated [:358] |
| 92   | Budget resume API                 | ❌     | No /resume-budget route; budgetCaps table unreferenced by any API/UI                                                                                                                              |
| 93   | Auto-kill on timeout              | ❌     | No activity timeout config for runs; no teardown-on-timeout                                                                                                                                       |
| 94   | Run cancellation API              | ❌     | No /cancel route; runs has no UPDATE writer at all                                                                                                                                                |
| 95   | Test/lint command config API      | ❌     | test_command/lint_command exist only as optional Zod fields [apps/web/src/lib/validations/repo.ts:15-17]; no PUT /settings/testing route                                                          |
| 96   | Test/lint command config UI       | ❌     | Repo settings page lacks the fields                                                                                                                                                               |
| 97   | Test/lint runner in sandbox       | ❌     | No sandbox runner; `test_failed` status never written                                                                                                                                             |
| 98   | Test results display UI           | ❌     | No run detail page                                                                                                                                                                                |
| 99   | PR creation activity              | ❌     | pr_url/pr_number columns/types only; existing pulls routes = AI PR review feature, not creation; Octokit installation client exists and is reusable [apps/web/src/lib/github.ts:93]               |
| 100  | Sandbox teardown activity         | ❌     | No teardown activity for ANY terminal state                                                                                                                                                       |
| 101  | End-to-end workflow assembly      | ❌     | Nothing to assemble; no Run workflow exists                                                                                                                                                       |

**Score: 0 ✅ · 0 ⚠️ · 35 ❌ · 0 ❓**

---

## Per-Stage Findings

### Stage 1 — Plan generation & approval (67–71)

Absent end-to-end. Greps for `plan_generating|plan_generated|files_to_modify|estimated_total_files|testing_strategy|plan_edit_history|steering_instruction` hit only schema/migrations/shared-types/db-tests — zero hits in `apps/api/app/` or `apps/api/src/`. No `/plan`, `/plan/edit`, `/approve`, `/reject` routes. Routers are search/repos/chunk/embed only (`apps/api/app/routers/`). No run-detail page anywhere in dashboard. Prerequisites present: `runs.plan` jsonb + `plan_edit_history` [packages/db/src/schema.ts:331-332], `PlanPayloadSchema` [packages/shared-types/src/index.ts:112], full 21-value `run_status` enum [schema.ts:285].

### Stage 2 — Guardrail configuration (72–74)

No no-go-zones or blast-radius CRUD routes exist. Tables exist and are seeded (`no_go_zones` schema.ts:415, unique(repo_id,file_pattern); `blast_radius_rules` :441, unique(repo_id); seed rows packages/db/src/seed.ts:127-139) but have zero readers/writers in app code. Counter-evidence found is a DIFFERENT feature: org-level "Custom Guardrails" CRUD at `apps/web/src/app/api/orgs/[orgId]/guardrails/route.ts:23,110` (name+severity PR-review rules) with UI at `dashboard/[slug]/settings/guardrails/page.tsx` — not glob patterns, not blast limits, wrong scope (org not repo).

### Stage 3 — Gate A (75–78)

`gate_a|gate_b|auto_rejected` greps across api/src/temporal hit only shared-types enum, schema enum, and db tests. No checker function, no workflow step, no `auto_rejected` write, no tests.

### Stage 4 — Approval wait & signals (79–81)

`apps/web/src/lib/temporal.ts:103,186,284` are getHandle calls for ingestion/triage/review workflows only; no signal is ever sent. SSE relay `/events` is an explicit placeholder ("available in Task 102") [services/sse-relay/src/index.ts:47-56]. Notification pipeline exists and is reusable — `createNotification()` [apps/web/src/lib/notifications.ts:51], internal HTTP route with X-Internal-Secret [apps/web/src/app/api/internal/notifications/route.ts:33], Temporal activity `send_in_app_notification_activity` [apps/api/app/activities/notifications.py:44] — but nothing produces `approval_requested`.

### Stage 5 — Sandbox (82–83)

`SANDBOX_PROVIDER` grep = zero matches repo-wide (.env.example, compose, Settings). e2b/modal appear only as pyproject description text. No provisioning module, no exec, no teardown. Only trace: `runs.sandbox_id` column [schema.ts:337] + enum states `sandbox_provisioning`/`sandbox_teardown`.

### Stage 6 — Agent loop (84–86)

Only `agent_event_logs` writers: LiteLLM cost-hook audit [infra/litellm_hooks.py:~182,358] and chat audit [chat/route.ts:153]. Sole non-migration `insert(runs)` = chat route [:145] writing audit rows with hardcoded status `"completed"` — NOT agent runs. No tool functions, no edit loop, `run_snapshots` never written, no rogue detection.

### Stage 7 — Gate B & rollback (87–90)

No actual-diff scan, no git revert/restore code. `paused_rogue_agent_rollback` appears only in enum defs + a notification-ui test string. diff_sanitizer.py cleans PR diffs for LLM review (read-path) — unrelated to gate checking. rollback.test.ts is a down-migration SQL test.

### Stage 8 — Budget / timeout / cancel (91–94)

Partial prerequisite from Epic 6: `BudgetLimitExceededException` [infra/litellm_hooks.py:53], `check_budget_cap` reading budget_caps [:384], current_spend update [:358]. Everything workflow-side absent: pause handler, `paused_budget_exceeded` transition, `/resume-budget`, `/cancel`, timeout timers. budgetCaps table unreferenced by any API/UI.

### Stage 9 — Testing guardrail (95–98)

test_command/lint_command exist only as optional Zod fields [apps/web/src/lib/validations/repo.ts:15-17]. No PUT /settings/testing route, no settings-page fields, no sandbox runner, `test_failed` never written.

### Stage 10 — PR creation & teardown (99–101)

`pr_url|pr_number|pr_opened|createPullRequest|pulls.create|Co-authored-by` hit columns/types only. Existing pulls/review internal routes = AI PR review feature. No teardown activity. Octokit App-auth installation client exists [apps/web/src/lib/github.ts:93] and would support PR creation — greenfield work remains.

**Runs-table usage outside migrations:** sole writer = chat/route.ts:145 (audit rows). Zero UPDATEs on runs anywhere. No Temporal Run workflow exists to emit history events. Python workers register only RepoIngestionWorkflow, IncrementalIngestWorkflow, IssueTriageWorkflow, PRReviewWorkflow [apps/api/app/workers/ingestion_worker.py:61-67].

---

## Guardrail Integrity

| Verdict                                                    | Finding                                                                                                                                                                                                                                                        |
| ---------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gate A determinism (no-LLM)                                | **NOT IMPLEMENTED — unverifiable.** Spec (Task 75) demands a deterministic check with no LLM call. Nothing exists to audit; no LLM contamination risk today only because nothing executes at all. When built: keep it a pure function, test-first per Task 78. |
| Gate B determinism                                         | **NOT IMPLEMENTED — unverifiable.** Same requirement shape as Gate A (Task 87).                                                                                                                                                                                |
| Gate B checks actual diff vs re-checking plan              | **ABSENT ENTIRELY.** The PRD's explicit requirement — re-check the _actual_ diff after execution, not just the plan — has zero implementation. No code reads `git diff` from any sandbox (no sandbox exists). Today nothing validates anything, plan or diff.  |
| Rollback / teardown completeness across ALL terminal paths | **CRITICAL-BY-ABSENCE.** Zero teardown code for ANY terminal path (completed, cancelled, auto_rejected, test_failed, paused_rogue_agent_rollback, timeout, budget-pause→kill, generic error). Task 100 covers all of these on paper but is unimplemented.      |

**Critical flags (per audit mandate):**

1. **Silent failure:** none live today — but the failure mode is inverted and worse: every Epic 7 feature _silently does not exist_. Any caller assuming guardrails are enforced would be wrong by design. The SSE relay stub even advertises a future endpoint rather than erroring.
2. **Orphaned sandbox:** impossible today (no sandbox can ever be provisioned). Becomes the #1 integrity risk the moment Tasks 82–86 land: teardown must be wired on ALL eight terminal paths, not just success — Task 100's own text acknowledges this.
3. **Bypassable guardrail:** today the "bypass" is total — there is no gate to bypass. Note also: `budget_caps` enforcement lives ONLY in the LiteLLM pre-hook (proxy-side); nothing app-side reads budget state, so any non-LiteLLM spend path would already be unbounded.

## Discrepancies (Task.md vs reality)

1. **Checkbox accuracy: GOOD.** All 35 Epic 7 boxes unchecked [task/Task.md:162-230]; reality agrees. No false-positive claims.
2. **Route-shape drift:** Task 74 specced `/dashboard/[orgSlug]/repos/[repoSlug]/settings/guardrails`, but existing repo routes use `[orgId]`/`[repoId]` params, not slugs. Implementers must either add slug resolution or amend the spec.
3. **Name collision trap:** an unrelated org-level `guardrails` page/route/API already exists (earlier epic). Task 72–74 implementers could mistake it for their target — it is not (different table, scope, semantics).
4. **Dependency-order inversion:** Task 84 requires publishing progress to Redis Pub/Sub, but that capability is specced in Task 102 (Epic 8) — and the SSE relay explicitly defers `/events` to "Task 102". Epic 7's agent loop depends on an Epic 8 deliverable.
5. **Task 70 forward-references** Slack webhook (Task 176) and email magic-link page (Task 178) as consumers of its Zod contract — fine, but noted so nobody builds those endpoints now.
6. **Plan storage:** no `plan_steps`/`plans` table exists; plan lives as jsonb on `runs.plan`. This matches Task 67's shape (`{summary, steps[], ...}` jsonb), so not a gap — recorded to prevent someone "fixing" it.

## Scenarios-Triggered Confirmation

**None triggered. Could not be.** Triggering Gate A requires a generated plan (none possible); awaiting approval requires a running Temporal Run workflow (only helloWorldWorkflow + 4 ingestion-family workflows exist); sandbox state requires a provisioner; run history requires history emission. Live verification of gates/sandbox/workflow-history was therefore replaced by exhaustive static absence-proof (greps cited per stage). Re-run this audit live once Epic 7 lands.

---

_End of report. Part 1 = over-engineering findings (report-only, nothing applied). Part 2 = Epic 7 absence verification with evidence._
