# EPIC 8 AUDIT — Tasks 102–127 (Observability, Live Feed & Dashboard)

**Date:** 2026-08-24 · **Mode:** verification pass, report only · **Repo state:** audited live against running dev environment

---

## Executive Summary

Epic 8 is **largely unbuilt**: of 26 tasks, **14 are MISSING outright**, **11 PARTIAL**, **0 full passes** among build-tasks.

**Calibration change vs. prior audit:** the earlier finding that "Epic 7 (Tasks 67–101) is entirely unimplemented" is **stale**. Epic 7 is now ~90% implemented (Temporal Run workflow, Gates A/B, sandbox docker+E2B, agent loop, approval endpoints, guardrails CRUD+UI, 63 unit tests) and has demonstrably executed in this environment (live DB contains runs in every lifecycle state including `paused_rogue_agent_rollback`). Consequently **no Epic 8 task is legitimately "blocked pending Epic 7"** — every gap found is an Epic 8 implementation gap.

The observability pipeline is **DB-write-only end to end today**: events land in `agent_event_logs`, nothing publishes to Redis per spec, no relay subscribes, no client consumes SSE, no HTTP surface replays events back out.

Status legend: ❌ MISSING · ⚠️ PARTIAL · ✅ PASS · 🔬 dynamic test deferred (needs mutating probes)

## Summary Table

| Task | Title                         | Status            | One-line reason                                                                                                                                                                                        |
| ---- | ----------------------------- | ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 102  | Event → Redis Pub/Sub publish | ❌ MISSING        | Zero publishers to `run:{runId}:events`; one off-spec publisher (`runs:{id}`); other 11 `agent_event_logs` writers publish nothing                                                                     |
| 103  | SSE relay service             | ⚠️ SKELETON       | 62-line stub; `/events` returns literal "to be implemented in Task 102" text; no psubscribe, no auth; absent from docker-compose; confirmed not running on :4001                                       |
| 104  | useRunEvents hook             | ❌ MISSING        | No `EventSource` / `useRunEvents` anywhere in apps/web                                                                                                                                                 |
| 105  | Live activity feed UI         | ❌ MISSING        | Org-level `activity-feed.tsx` exists (different feature); zero run-event feed/cost ticker                                                                                                              |
| 106  | Run replay API                | ❌ MISSING        | No `GET .../runs/[runId]/events` route anywhere; `agent_event_logs` write-only from every HTTP surface                                                                                                 |
| 107  | Snapshot persistence          | ⚠️ PARTIAL        | Schema complete; real writers exist (`run_planning.py:85`, `run_agent.py:80`); agent-loop rows record `[]` RAG chunks + `"agent-loop tool selection"` prompt — thinner than spec's exact-prompt intent |
| 108  | Snapshot viewer UI            | ❌ MISSING        | No "Context Snapshots" UI anywhere                                                                                                                                                                     |
| 109  | Re-run API                    | ❌ MISSING        | No rerun route in web or api                                                                                                                                                                           |
| 110  | Cost dashboard                | ❌ MISSING        | `/settings/billing` is Stripe subscriptions; `cost_delta` has writers-in-code but **zero rows exist in live DB** and zero readers                                                                      |
| 111  | Budget caps UI                | ❌ UI missing     | Backend enforcement EXISTS (`infra/litellm_hooks.py:605-638`); no forms/bars/routes; schema gaps noted below                                                                                           |
| 112  | BYOK key API                  | ❌ routes missing | Storage design excellent (Vault path-ref only); resolver has **zero callers**; no POST/GET/DELETE routes                                                                                               |
| 113  | BYOK key UI                   | ❌ MISSING        | No settings/keys page; zero "byok" hits in apps/web                                                                                                                                                    |
| 114  | BYOK → LiteLLM routing        | ❌ MISSING        | 0 of 9 LLM call sites resolve BYOK; proxy uses static env keys; only 3 of 9 sites enforce budgets/send org metadata                                                                                    |
| 115  | Model selection API           | ❌ route missing  | `model_configs` schema+seed exist; zero consumers; no PUT route                                                                                                                                        |
| 116  | Model picker UI               | ❌ MISSING        | Settings page has two AI toggles only; no dropdown/provider grouping/BYOK indication                                                                                                                   |
| 117  | Model → execution wiring      | ❌ MISSING        | All LLM calls use env default `RUN_PLAN_MODEL=gpt-4o-mini`; `model_configs` never queried                                                                                                              |
| 118  | Dashboard layout shell        | ⚠️ PARTIAL        | Solid responsive shell/bell/logout/mobile-nav; **org switcher MISSING** (⌘K palette workaround); sidebar shows active org name only                                                                    |
| 119  | Org overview page             | ❌ STUB           | Placeholder heading + link; zero DB queries                                                                                                                                                            |
| 120  | Repo detail page              | ❌ MISSING        | Route 404s (subroutes exist, landing `page.tsx` absent); retry-ingestion backend unused; no Start-AI-Run action; breadcrumb points at own 404                                                          |
| 121  | Issues list w/ triage         | ⚠️ PARTIAL        | Single impl (dup check CLEAN); badges+filters done; no pagination (hard cap 200), no detail route, no Generate Plan; orphaned nav-wise                                                                 |
| 122  | Run detail page (full)        | ⚠️ PARTIAL        | Plan/approve/edit-steer/Gate A functional; Gate B fail UI, SSE feed, snapshots tab, cost display, PR link, budget-paused all ABSENT; 17 of 21 status enum values unhandled                             |
| 123  | Runs list page                | ⚠️ PARTIAL        | Status/date + empty state + start-form only; missing issue-title/triggered-by/cost/duration/PR columns, status filter, pagination                                                                      |
| 124  | Repo settings page            | ⚠️ MIXED          | General(test/lint) ✅ · Guardrails ✅ functional CRUD · Model Selection ❌ · Danger zone ❌ from settings · no tabs structure                                                                          |
| 125  | Global Start Run flow         | ⚠️ MINIMAL-E2E    | Works end-to-end (form → POST → Temporal trigger → redirect) but title-only; issue-scoped selection absent though schema supports it                                                                   |
| 126  | Pre-run cost estimation fn    | ❌ MISSING        | No estimator/pricing math/tests anywhere in apps/api                                                                                                                                                   |
| 127  | Cost estimate in plan review  | ❌ MISSING        | Ghost props (`estimatedCost`, `totalCost`) typed but never rendered                                                                                                                                    |

---

## Per-Task Findings — Group A (independent of Epic 7)

### Task 102 — Event publishing to Redis Pub/Sub — ❌ MISSING

Channel `run:{runId}:events` has **zero publishers repo-wide**. Full inventory of the 11 INSERT sites into `agent_event_logs`:

| Writer                       | Location                                          | Publishes?                                                                                                                          |
| ---------------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| LiteLLM cost hook            | `infra/litellm_hooks.py:286-302` (call site :685) | NO — asyncpg insert only                                                                                                            |
| Plan persist helper          | `apps/api/app/activities/run_planning.py:69-81`   | NO                                                                                                                                  |
| Gate A rejection             | `run_planning.py:299-306`                         | NO                                                                                                                                  |
| Gate B rejection             | `run_gate_b.py:112-119`                           | NO                                                                                                                                  |
| Sandbox provision / teardown | `run_execution.py:33-42,77-84`                    | NO                                                                                                                                  |
| Tests run                    | `run_testing.py:53-61`                            | NO                                                                                                                                  |
| PR created/skipped           | `run_publish.py:98-105,82-89`                     | NO                                                                                                                                  |
| Agent step                   | `run_agent.py:56-62`                              | **OFF-SPEC**: publishes to `runs:{run_id}` (plural prefix, no `:events`) via private `_publish_progress` (:31-38), payload ≠ DB row |
| Host teardown route          | `app/routers/runs_internal.py:58-63`              | NO                                                                                                                                  |

Not centralized, not duplicated — event publishing simply doesn't exist for the spec'd channel. Bonus slop: `_publish_progress` builds a fresh aioredis client per call (`run_agent.py:36`). Cheapest build path: one shared `emit_event()` helper that inserts+publishes atomically, swap all 11 call sites.

### Task 103 — SSE relay service — ⚠️ SKELETON ONLY

Full source = 62 lines (`services/sse-relay/src/index.ts`):

- Subscribes to NOTHING (ioredis used solely for `/health/redis` ping, :26-45)
- `/events` endpoint is a self-documenting placeholder returning plain text: _"SSE Relay Service Active. Event streams will be available in Task 102."_ (:47-56). No `text/event-stream`, no auth, no CORS
- **Deployment evidence: NONE as persistent service.** Not in `infra/docker-compose.yml` (which runs postgres/pgbouncer/db-backup/redis/temporal/temporal-ui/vault/litellm); zero fly.toml/railway/render/k8s/Procfile hits; docs-only references (README.md:19,39)
- Live probe today: `/health` returns ok JSON; `/events` returns the placeholder string verbatim

### Task 104 — useRunEvents hook — ❌ MISSING

Glob/grep for `useRunEvents*`, `EventSource`, `text/event-stream` across apps/packages: zero hits. No backfill logic, no reconnect/backoff, no cleanup. Closest behavior: `run-review-view.tsx` does `router.refresh()` plus a one-shot `setTimeout(refresh, 4000)` after actions (:101,:131,:159,:185).

### Task 105 — Live activity feed component — ❌ MISSING (for run events)

`components/activity/activity-feed.tsx:35` renders org-level GitHub activities (PR reviews/triage), server-rendered, no color-coding/auto-scroll/cost total. Admin cousin exists (`recent-activity-feed.tsx`). No run-event timeline rendered anywhere. The marketing landing page advertises "Live SSE Stream Relay / Port 4001 Push" (`app/page.tsx:569-572`) — the only place the feature fully works is the landing page copy.

### Task 106 — Run replay API — ❌ MISSING

No `GET .../runs/[runId]/events` route in Next.js app router nor FastAPI (routers = chunk/embed/repos/runs_internal/search only). Closest: run detail GET returns whole run row, no events array. **Live DB holds 153 real event rows across 10 event types** — the fixture data for this endpoint already exists; only the endpoint doesn't.

### Tasks 110/111 — Cost dashboard & budget caps UI — ❌ BOTH

- `/dashboard/[slug]/settings/billing/page.tsx:83` is Stripe subscription billing (plan cards, checkout, `org_usage` counters). Zero references to `cost_delta`/`costDelta` in all of apps/web. No chart lib wired to spend data; no spend-per-repo/run queries; no remaining-budget computation.
- Budget caps UI: no forms/progress bars/warn thresholds; no caps CRUD endpoints. Enforcement backend EXISTS and looks solid: `litellm_hooks.py:605-638` pre-call hook matches org-level + repo-level caps, rejects with `BudgetLimitExceededException` fail-closed on DB error.
- Schema gaps found: `budget_caps.capType` enum includes `per_issue` but there is **no issue_id column** (a per-issue row silently acts as a repo cap if repo_id set); `period_start` is never rotated by any code — monthly caps are monthly in name only.
- 🔬 Live probe result: `agent_event_logs` contains **zero rows with cost_delta > 0** — the LiteLLM cost hook has never fired against this database. Even a perfectly-built dashboard would render empty today. The "verify against real sparse Epic 6 data" premise fails on empty data.

### Tasks 112/113 — BYOK management — ❌ API+UI MISSING, storage layer ✅

The storage design is the best part of the whole epic:

- `byok_keys` table holds only `vault_secret_path` (`packages/db/src/schema.ts:629-648`) — no ciphertext/raw-key columns anywhere
- Actual keys live in Vault KV-v2 `secret/data/devorbyx/byok/{org_id}/{provider}` (`docs/SECRETS_MANAGEMENT.md:106-114`, seeded via `infra/scripts/init-vault.sh:109-123`)
- Resolver `apps/api/app/core/secrets.py:144-146` fetches from Vault with 300s TTL cache, 404→`{}`
- RLS policy present (`0017_enterprise_scale.sql:55,89`)

But: **the resolver has zero callers**, and no POST/GET/DELETE routes exist (`find apps/web/src/app/api/orgs` — absent). Owner gating moot (nothing to gate; pattern elsewhere is `withRole("owner")`).

### Task 114 — BYOK wired into LiteLLM routing — ❌ MISSING

Proxy config uses static env platform keys (`infra/litellm_config.yaml:38-52`); the comment "--- BYOK Provider Models ---" labels platform keys misleadingly. No dynamic model registration, virtual keys, or per-request key headers anywhere.

Per-call-site routing reality (9 sites):

| Call site                                               | Auth                       | org/repo metadata | Budget enforced | Cost tracked                     |
| ------------------------------------------------------- | -------------------------- | ----------------- | --------------- | -------------------------------- |
| Issue triage (`services/issue_triage.py:129`)           | master key                 | YES               | YES             | YES                              |
| Commit summary (`services/commit_summary.py:75`)        | master key                 | YES (no run_id)   | YES             | Caps only                        |
| PR review (`activities/pr_review.py:149`)               | master key                 | YES (no run_id)   | YES             | Caps only                        |
| Plan gen (`services/plan_generator.py:100-115`)         | master key                 | NO                | NO              | NO                               |
| Agent loop (`services/agent_loop.py:85`)                | master key                 | NO                | NO              | NO                               |
| Commit fix (`activities/github_git_activities.py:233`)  | master key                 | NO                | NO              | NO                               |
| Embeddings (`ingestion/embedder.py:196`)                | master key                 | NO                | NO              | NO                               |
| Ask Project chat (`web/chat/route.ts:160-172`)          | master key/fallback        | NO                | NO              | NO (writes own row, costDelta=0) |
| Web vector search (`web/lib/ai/vector-search.ts:24-49`) | master key/OPENAI fallback | NO                | NO              | NO                               |

BYOK resolution: **0 of 9**. Key-material logging risk LOW (prompts redacted pre-flight `litellm_hooks.py:568-603`; Sentry scrubs `api_key`; chat stores SHA-256 fingerprint only).

### Tasks 115/116 — Model selection API/UI — ❌ routes+UI missing

Schema exists and is sound (`schema.ts:593-619`: repo-scoped, provider enum + model_name + isDefault), seeded in `seed.ts:141-159`, RLS added. But zero application code reads or writes it (grep `modelConfigs|model_configs`: 0 hits outside seed/tests). De-facto catalog lives in `litellm_config.yaml` only. Settings page (`repo-ai-settings-view.tsx`) has two toggles; no picker/grouping/BYOK indicator. Note: no unique constraint on repo_id + `onConflictDoNothing` in seed is a no-op — rerunning seed duplicates rows.

### Task 117 — Model selection into execution — ❌ MISSING (data shape ready)

All call paths hardcode env defaults (`config.py:64` RUN_PLAN_MODEL=gpt-4o-mini; `plan_generator.py:102`; `run_agent.py:91,93`). `runs.model_name` provenance is the env default laundered through LiteLLM echo (`run_planning.py:47,56-67`), never model_configs. Chat allows client-requested model (`chat/route.ts:174-193`) bypassing configs too. Shape consumable by future workflow: yes (varchar(64) truncation pattern already established).

### Task 118 — Dashboard layout — ⚠️ PARTIAL

EXISTS: auth-guard layout (`dashboard/layout.tsx:12-25`), org membership guard + responsive shell (`[slug]/layout.tsx:30-100`), top bar with NotificationBell (Task 42, popover + unread badge, `notification-bell.tsx:129-208`), UserNav w/ logout, MobileNav sheet sharing nav config (`nav-config.ts:33-59`).
MISSING: **org switcher** (zero hits; sidebar shows active org name only, not clickable list; switching = ⌘K palette or logout/relogin). Minor: layout fetches `org.name` but passes only `orgSlug` (:92-93) — sidebar shows slug forever, one-prop fix.

### Task 119 — Org overview — ❌ STUB

`[slug]/page.tsx:18-39`: placeholder heading + slug in `<code>` + connect link. Zero DB queries; renders identically for every org. Metrics endpoints to wire it to already exist unused (`api/orgs/[orgId]/metrics/route.ts`, `top-repos/route.ts`). Zero-data case trivially "handled" because nothing reads data.

### Task 120 — Repo detail — ❌ MISSING (hub gap)

`repos/[repoId]/page.tsx` does not exist → 404. Sub-routes (analytics/ask/chat/issues/remediations/runs/settings) exist but are reachable only by URL. Ingestion badge component exists (`repo-status-badge.tsx:19-81`) but unused here; retry backend exists (`index/route.ts:22-36`, maintainer-gated) with no UI caller; no "Start AI Run" action anywhere. Runs-page breadcrumb links to this 404 (`runs/page.tsx:104-106`).

### Task 121 — Issues list — ⚠️ PARTIAL (+ duplication verdict CLEAN)

Exactly ONE issues-list implementation: route `issues/page.tsx` + `repo-issues-view.tsx`, with doc comments confirming Epic 6 Task 66 was built _at this same route_. **No duplication.** Done: triage badges (classification/difficulty/priority/confidence :84-110), six client-side filters + count readout (:118-226). Missing: true pagination (server cap 200, :70-76), issue detail route (rows expand inline instead), "Generate Plan" action (zero hits). **Orphaned**: sidebar nav has no Issues item and its Repos item targets the nonexistent repos index — page reachable only by direct URL/sign-in callback.

### Task 123 — Runs list — ⚠️ PARTIAL

Exists (`runs/page.tsx` + `runs-list-view.tsx`) with status badges, date sort (server-side only), empty state ("No runs yet"), click-through to run detail, start-run form. Missing per spec: issue-title/triggered-by/cost/duration/PR-link columns, status filter, pagination (cap 100). List is static after mount (`useState(initialRuns)`).

### Task 124 — Repo settings — ⚠️ MIX (per-tab)

No tabs structure — single stacked page + guardrails subroute.

| Tab                          | Verdict                                                                                                                                |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| General (test/lint commands) | ✅ `TestingConfigView` → PUT settings/testing (`settings/page.tsx:123-129`); repo _name_ editing absent                                |
| AI toggles                   | ✅ PATCHes repo (`repo-ai-settings-view.tsx:45-46`) — not in spec but fine                                                             |
| Guardrails                   | ✅ functional CRUD: POST/DELETE no-go-zones, PUT blast-radius (`guardrails-config-view.tsx:58-109`); gap: no blast-radius clear/delete |
| Model Selection              | ❌ absent entirely                                                                                                                     |
| Danger zone disconnect       | ❌ absent from settings; disconnect flow lives on connect view (`repo-connect-view.tsx:1059-1113` → DELETE repo soft-deactivate)       |

### Task 125 — Start Run flow — ⚠️ MINIMAL BUT REAL E2E

Trace verified: title-only form (`runs-list-view.tsx:40-58`, role-gated) → POST `runs/route.ts:29` (`withRole("contributor")`, Zod `createRunSchema`) → insert run `queued` (:58-66) → `startRunWorkflow` starts Temporal `"RunWorkflow"` id `run-${runId}` (`temporal.ts:320-360`) → stores `temporalWorkflowId` → client redirects to run detail. **A Temporal workflow actually triggers today.** Missing: guided multi-step UX, issue selection (schema accepts optional `issueId`, UI never sends), runs-list refetch after start.

### Task 126 — Cost estimation function — ❌ MISSING

No estimator/pricing-table/unit tests anywhere in apps/api. Only post-hoc tracking exists. Inputs that would feed it already exist (`schemas/run.py:63-64` estimated files/lines; Gate A validates them). No TS mirror → no duplicate-math risk yet.

### Task 127 — Estimate display in review UI — ❌ MISSING (+ ghost props)

Plan review shows model name (`run-review-view.tsx:206-208`) and file/line estimates (:270-276) but no cost range, no remaining budget. `RunPlanStep.estimatedCost?: number` (:17) and `RunDetail.totalCost` (:49) are typed and never rendered — interface stubbed for this task, wiring abandoned.

---

## Per-Task Findings — Group B (was flagged Epic-7-dependent; dependency NOW SATISFIED)

Prior-audit framing said these were blocked. Recalibrated: Epic 7 exists and executes, so these are ordinary build gaps, not blockers.

### Task 107 — Snapshot persistence — ⚠️ PARTIAL

Schema complete per spec (`schema.ts:434-459`: fullSystemPrompt, fullUserPrompt, retrievedRagChunks jsonb, repoCommitSha(40), modelName(64), modelParameters jsonb, rawLlmResponse; indexed (run_id, step_number)). Real writers:

- Plan generation snapshot: `run_planning.py:85`
- Per-agent-step snapshot: `run_agent.py:80` — but records `"agent-loop tool selection"` as system prompt, action JSON as user prompt, **empty `[]` RAG chunks**, env-default model. Mechanism ✅, fidelity thinner than spec's "exact system prompt, user prompt, retrieved chunks" intent.

### Task 108 — Snapshot viewer — ❌ MISSING

Zero "Context Snapshots" UI under `[repoId]`. Verification base ready: live DB holds **102 real snapshot rows**; seed adds one canonical fixture (`seed.ts:288-309`) with prompts/chunks/raw response populated.

### Task 109 — Re-run API — ❌ MISSING

No rerun route in either app. Nothing role-gated, nothing copies issue context, nothing accepts alternate model.

### Tasks 122 — Run detail page — ⚠️ PARTIAL (per-section)

| Section                   | Status  | Evidence                                                                                                                                                                                |
| ------------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status badge              | PARTIAL | raw string render, styled variants only for rejected/auto_rejected/awaiting_approval (`run-review-view.tsx:194-205`); **17 of 21 enum values unstyled/unhandled** (`schema.ts:335-357`) |
| Plan display              | ✅      | :236-278                                                                                                                                                                                |
| Approve / Reject          | ✅      | :342-361 → approve\|reject routes; owner/maintainer gated; 409 outside awaiting_approval (`approve/route.ts:50`)                                                                        |
| Plan edit/steer + history | ✅      | :110-135,:292-318,:363-377                                                                                                                                                              |
| Gate A results            | ✅      | violations alert when auto_rejected + Regenerate Plan (:222-234,:320-329)                                                                                                               |
| Gate B fail UI            | ❌      | no paused_rogue_agent_rollback handling anywhere                                                                                                                                        |
| Live activity feed (SSE)  | ❌      | static refresh + one-shot 4s timer (:76-85)                                                                                                                                             |
| Test results              | PARTIAL | test_failed alert dumps rejectionReason + Retry button (:280-290,:331-340); no structured output                                                                                        |
| Snapshots tab             | ❌      | absent                                                                                                                                                                                  |
| Cost so far               | ❌      | typed, never rendered (:49)                                                                                                                                                             |
| PR link                   | ❌      | prUrl/prNumber not even selected (`page.tsx:72-85`)                                                                                                                                     |
| Budget-paused UI          | ❌      | no branch; resume-budget signal exists server-side only (`temporal.ts:300`)                                                                                                             |

Live DB makes several unhandled states **real user-facing states today**: `executing`(7), `approved`(3), `paused_rogue_agent_rollback`(2), `queued`(1), `plan_generating`(1) all exist in data.

### Task 117 / 125 / 127 dependency notes — see Group A entries; dependencies satisfied, work simply absent.

---

## Epic 7 Current State (recalibration basis)

~90% implemented, materially executed:

- Workflow assembly: `apps/api/app/workflows/run_workflow.py:58-544` — plan gen → Gate A loop w/ steering regeneration → approve/reject/edit_plan/resume_budget/retry_tests signals → sandbox provision → agent loop w/ budget pause-resume → Gate B + rogue rollback → testing guardrail + retry → PR creation → teardown/cancel cleanup. Worker registers everything (`workers/ingestion_worker.py:113-169`, `Dockerfile.worker`)
- Gates: pure deterministic checkers + 35 unit tests (`services/gate_a.py`, `gate_b.py`, `tests/test_gate_a.py`(20), `test_gate_b.py`(15))
- Sandbox: factory + docker provider (network_mode=none, caps) + E2B; no Modal (`services/sandbox/`)
- Agent loop + 6 tools incl. Co-authored-by trailer (`tools.py:19-67`)
- Approval endpoints + Zod schemas (`lib/validations/run.ts:7-25`)
- Guardrails CRUD + UI, testing config API/UI, approval_requested notifications (`run_workflow.py:207-225`)
- Remaining Epic 7 gaps: no notification on budget-pause/test-failed; no Modal provider; seed covers only happy-path completed run

**Live proof of execution** (queried today): 38 runs spanning statuses `completed(12) executing(7) cancelled(6) awaiting_approval(5) approved(3) paused_rogue_agent_rollback(2) plan_generating(1) queued(1) rejected(1)`; 153 agent_event_logs rows incl. 64 agent_step, 36 plan_generated, 2 gate_b_rejected.

## Epic 7 Dependency Map

| Task             | Depended on Epic 7?            | Dep status now                    | Consequence                                                |
| ---------------- | ------------------------------ | --------------------------------- | ---------------------------------------------------------- |
| 102–106          | No                             | n/a                               | Plain greenfield gaps                                      |
| 107              | Task 84 loop                   | satisfied                         | Writers exist; content-fidelity gap only                   |
| 108/109          | Snapshots/runs data            | satisfied (fixtures exist)        | Unbuilt, not blocked                                       |
| 110–116          | No                             | n/a                               | Greenfield; 110 additionally starved of cost data (0 rows) |
| 117              | Workflow plumbing              | satisfied shape-wise              | Unbuilt                                                    |
| 118–121, 123–124 | No                             | n/a                               | Greenfield/partial                                         |
| 122              | SSE chain (103/104) + sections | partially satisfied               | Sections gated by 103/104 being built                      |
| 125              | Run workflow                   | satisfied — actually triggers     | Works E2E modulo creds                                     |
| 126–127          | None / Task 71 page            | satisfied (`run-review-view.tsx`) | Unbuilt, trivially wireable                                |

**Bottom line:** zero tasks remain legitimately "blocked pending Epic 7."

## Task 66 / Task 121 Duplication Check

**CLEAN — no duplication.** Exactly one issues-list implementation (`issues/page.tsx` + `repo-issues-view.tsx`); doc comments confirm Task 66 shipped at that same route. Task 121's residual scope (pagination, detail route, Generate Plan) was never added. Real problem is discoverability: page is orphaned (no sidebar entry; parent Repos nav 404s).

## Discrepancies (Task.md vs Reality)

1. **Checkbox drift is total**: all boxes for Tasks 67–127 unchecked while Epic 7 ≈90% implemented, Task 66 shipped, and much Epic 8 backend (workflow triggers, budget hooks, snapshot writers) exists. Task.md systematically under-reports.
2. Route contract divergence: spec `[orgSlug]`/`[repoSlug]` vs actual `[slug]`/`[repoId]` UUIDs throughout.
3. Marketing landing claims working "Live SSE Stream Relay / Port 4001 Push"; relay is an unrunning placeholder.
4. `infra/litellm_config.yaml:38` comment labels platform env keys "--- BYOK Provider Models ---".
5. Seed produces exactly one completed run/event/snapshot — no awaiting_approval/failed/paused fixtures despite those states existing in live data.
6. `NEXT_PUBLIC_SSE_URL` set in `.env.example:8` + `.env.local:8`, consumed nowhere.
7. LiteLLM cost hook code ships but **has never produced a row in this environment** — Epic 6's "cost tracking works" premise is unverified here.

## Live Verification Addendum (probes run 2026-08-24)

| Probe                        | Result                                                                                                            |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Web :3000                    | UP; `/dashboard` → 307 sign-in (auth guard live)                                                                  |
| Relay :4001                  | DOWN initially; started manually: `/health` → ok JSON; `/events` → literal placeholder text, no text/event-stream |
| Postgres :5432               | UP; queried read-only                                                                                             |
| Redis :6379 / Temporal :7233 | DOWN during audit window                                                                                          |
| DB fixtures                  | 513 orgs / 23 repos / 38 runs / 153 events / 102 snapshots / **0 model_configs / 0 byok_keys / 1 budget_cap**     |
| Cost data                    | 0 rows with cost_delta > 0 — hook never fired here                                                                |

🔬 **Deferred dynamic tests** (require infra up + mutating actions): synthetic Redis publish→relay→SSE roundtrip; kill-connection reconnect; backfill ordering; BYOK roundtrip via real triage/chat call; Owner-gate 403 proofs; billing math vs seeded spend. Most have nothing to test until Tasks 102–106/110/112/114 are built.

---

## Appendix: Over-Engineering Audit (whole tree, ponytail rules)

Ranked, import-verified findings — over-engineering only, correctness excluded:

1. `delete` Dead motion cluster — zero external importers: `ui/sidebar.tsx` shim → `animated-sidebar.tsx` → `shared-layout-bg.tsx`. Delete all three. [-1208 ln]
2. `stdlib` LiteLLM JSON-call + exponential-backoff block copy-pasted 3× (issue_triage ~180-ln block, commit_summary near-identical, embedder same pattern; plan_generator 4th weak variant) → one shared `call_litellm_json(prompt, schema, fallback)` helper. [-~350 ln]
3. `delete` Orphan shadcn components, zero importers: `ui/dropdown-menu.tsx`(544), `ui/data-table.tsx`(92), `ui/field.tsx`(68). [-704 ln]
4. `yagni` sse-relay stub service until Tasks 102/103 are real. [-~110 ln, -1 workspace]
5. `shrink` Root devDeps `@temporalio/worker`+`@temporalio/workflow` exist solely for a 44-line hello-world smoke runner (`infra/temporal/*`, script `temporal:verify`) → client ping or move into web which owns `@temporalio/client`. [-~90 ln, -2 deps]
6. `delete` `packages/database/` — 15-line re-export shim of `packages/db/src/schema`; zero code importers (docs/plans mention only). [-15 ln, -1 dir]
7. `delete` `sendDataExportEmail` — zero callers, mock-only. [-40 ln] [lib/email.ts:74]
8. `delete` `lib/guardrails/engine.ts` — 14-line re-export facade, zero importers.
9. `delete` `log_streaming_workflow.py` — alias of audit_streaming_workflow, zero importers. [-6 ln]
10. `shrink` Logout handler duplicated verbatim (mobile-nav/user-nav) → one `signOutAndRedirect()` helper. [-12 ln]
11. `shrink` Third `formatRelativeTime` impl (Intl-based, exported, self-used only) in session-sidebar; canonical in lib/utils/time.ts. [-~25 ln]
12. `delete` `closeRedisClient` — exported, zero callers. [-12 ln] [lib/rate-limit.ts:109]
13. `delete` Empty `apps/api/app/ai/` package — docstring-only scaffold; prompt assembly lives in web. [-1 dir]
14. `delete` `layout/user-nav.tsx` 1-line re-export, zero importers. [-1 ln]
15. `delete` Dead consts: `SCIM_PATCH_OP_SCHEMA`, `NOTIFICATION_CATEGORIES` (definition-only). [-3 ln]
16. `native` `services/sse-relay/dist/index.js` (10k-line vendored bundle) is NOT git-tracked (gitignored) — local rm only, not a repo finding. [-0 repo ln]
17. `shrink` Import-path split: 142 files via `@/db` barrel vs 5 importing `@devorbyx/db` directly — consistency, pick one.

Verified clean: sandbox factory (2 real products, both wired); no dual HTTP/date/state-manager libs; no hand-rolled uuid/deepclone/debounce; no >20-line commented-out blocks; swagger-ui-react/highlight.js genuinely imported; DOPPLER_* vars CLI-consumed (left alone).

**net: -2,560 lines tracked code, -2 dependencies possible.**
