# Epic 8 Completion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (inline, chosen) to implement this plan phase-by-phase. Steps use checkbox (`- [ ]`) syntax for tracking. Commit + verify after every phase. Stop after any fully-verified phase; resume in fresh session from this doc.

**Goal:** Close every gap in EPIC-8-AUDIT.md (Tasks 102–127): observability pipeline, cost tracking, BYOK, model selection, dashboard pages — each verified against live data.

**Architecture:** Monorepo: `apps/web` (Next.js :3000, better-auth, drizzle), `apps/api` (FastAPI :8000, uv/pytest), `packages/db` (drizzle schema/migrations/seed), `services/sse-relay` (Bun :4001), `infra/` (docker-compose: postgres/pgbouncer/redis/temporal/vault/litellm). LiteLLM proxy on :4000 with hooks in `infra/litellm_hooks.py` (runs inside proxy container — cannot import apps/api code).

**Spec:** EPIC-8-AUDIT.md (repo root) — read before any phase.

## Global Constraints

- Bun monorepo (`bun.lock`, `packageManager: bun@1.4.0`); Python via `uv`; migrations: `bun run db:generate` then `bun run db:migrate` (custom runner `packages/db/src/migrate.ts`).
- Verify commands: `cd apps/api && uv run pytest` · root `bun run typecheck && bun test` (web tests) · `bun run lint`.
- Env bring-up: `bun run infra:up`. Postgres/web usually up; Redis/Temporal were DOWN during audit.
- Every phase ends with LIVE verification against real data + git commit. "Wrote the code" ≠ done.
- Locked design decisions (user-approved):
  1. `agent_event_logs` gains nullable `org_id`/`repo_id` columns (non-run LLM costs tracked).
  2. SSE auth = short-lived HS256 token minted by Next API, relay verifies signature only.
  3. BYOK routing = per-request `api_key` field in LiteLLM JSON body.
  4. Task 120 repo detail page built fully in early-fix phase.
- Do NOT touch Task.md checkboxes.
- Final deliverable: `EPIC-8-COMPLETION-REPORT.md` with per-phase live evidence.

## Key Research Facts (verified 2026-08-24)

- Run review view: `apps/web/src/components/repos/run-review-view.tsx` (NOT under app route dir). Status badge :194-205 handles only rejected/auto_rejected→destructive, awaiting_approval→secondary, rest outline.
- 21 run statuses (`packages/db/src/schema.ts:335-357`): queued, plan_generating, plan_generated, gate_a_checking, auto_rejected, awaiting_approval, rejected, approved, sandbox_provisioning, executing, paused_budget_exceeded, gate_b_checking, paused_rogue_agent_rollback, testing, test_failed, pr_opening, pr_opened, sandbox_teardown, completed, cancelled, human_takeover.
- Live DB: 38 runs (executing 7, cancelled 6, completed 12, awaiting_approval 5, approved 3, paused_rogue_agent_rollback 2, plan_generating 1, queued 1, rejected 1); 153 events; 102 snapshots; **0 rows cost_delta>0**; 513 orgs/23 repos; 1 budget_cap; 0 model_configs; 0 byok_keys.
- Cost hook never fired ROOT CAUSE: no call site sends `run_id` metadata AND `agent_event_logs.run_id` NOT NULL ⇒ insert skipped. Hook code: `infra/litellm_hooks.py:284-302` insert, :605-638 budget pre-check, :685 call inside `async_success_hook`, registered via yaml callbacks (`litellm_settings.callbacks: [litellm_hooks.proxy_handler_instance]` litellm_config.yaml:57-58). Proxy launched by docker-compose service `litellm` (:4000), mounts hooks file.
- `budget_caps` (`schema.ts:556-584`): cap_type enum {per_issue, per_repo_monthly, per_org_monthly}; NO issue_id column; uniques `(org_id, repo_id, cap_type)` + partial `(org_id, cap_type) WHERE repo_id IS NULL`. period_start never rotated anywhere.
- `agent_event_logs` (`schema.ts:407-425`): id, run_id NOT NULL FK, timestamp, event_type varchar(64), summary_text text, actor_id nullable, cost_delta numeric(10,6).
- `_publish_progress`: `apps/api/app/activities/run_agent.py:31-42` publishes `runs:{run_id}` (off-spec), builds aioredis client per call. Snapshot writer :79-95 records placeholder prompt + `[]` chunks + `settings.RUN_PLAN_MODEL` (:91-93).
- 9 LLM call sites (7 py + 2 ts):
  | #   | Site             | Location                                                                 | Notes                                                                                                                              |
  | --- | ---------------- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
  | 1   | issue triage     | `apps/api/app/services/issue_triage.py:186` (block :151-311)             | metadata yes, retry+backoff, fallback                                                                                              |
  | 2   | commit summary   | `apps/api/app/services/commit_summary.py:135`                            | near-clone of triage                                                                                                               |
  | 3   | PR review        | `apps/api/app/activities/pr_review.py:180`                               | single POST, no retry                                                                                                              |
  | 4   | plan gen         | `apps/api/app/services/plan_generator.py:117`                            | no metadata/retry; endpoint loop /chat/completions then /v1/...                                                                    |
  | 5   | agent loop       | `apps/api/app/services/agent_loop.py:93` `_default_llm`                  | 5 attempts linear sleep; budget keyword → AgentBudgetExceededError; stubs RUN_AGENT_LLM_STUB/RUN_SIMULATE_BUDGET_EXCEEDED :68-83   |
  | 6   | commit fix       | `apps/api/app/activities/github_git_activities.py:254`                   | json_object format                                                                                                                 |
  | 7   | embeddings       | `apps/api/app/ingestion/embedder.py:236`                                 | /embeddings endpoint, 1536-dim validation                                                                                          |
  | 8   | Ask Project chat | `apps/web/src/app/api/orgs/[orgId]/repos/[repoId]/chat/route.ts:161-172` | Vercel AI SDK streamText + createOpenAI baseURL normalize /v1; client-model bypass :174-175; own runs+agentEventLogs rows :184-206 |
  | 9   | vector search    | `apps/web/src/lib/ai/vector-search.ts:24-49`                             | embed(), same key chain                                                                                                            |
- BYOK resolver: `apps/api/app/core/secrets.py:144-146` `get_byok_key(org_id, provider)` → Vault KV v2 `devorbyx/byok/{orgId}/{provider}`, 300s TTL cache, miss→{}. Singleton `secrets_manager` :172. Zero callers today.
- Conventions: settings singleton `app/core/config.py` (RUN_PLAN_MODEL :64, LITELLM_PROXY_URL :62, LITELLM_MASTER_KEY :63); DB pool `core/database.py:get_db_pool()`; Redis: NO shared module (ad-hoc in main.py:31, run_agent.py:36). API auth = only `verify_internal_api_secret` (internal routes). Tests flat `apps/api/tests/test_*.py`.
- Web: `@/db` → `apps/web/src/db/index.ts` re-export shim of `@devorbyx/db`. Temporal client `apps/web/src/lib/temporal.ts` (`startRunWorkflow` :320-361, workflow id `run-${runId}`, queue `devorbyx-ingestion-queue`; signals approve|reject|edit_plan|resume_budget|retry_tests :301, generic `signalRunWorkflow` :377-385).
- Metrics endpoints exist unused: `api/orgs/[orgId]/metrics/route.ts` ({metrics/timeSeries, summary}, maintainer+) and `top-repos/route.ts` ({most_active, most_violations} top5).
- Seed: `packages/db/src/seed.ts` (model_configs :141-159 onConflictDoNothing NO-OP — missing unique constraint; run fixture :275-312). Scripts at packages/db + mirrored root (`db:generate|migrate|seed|push|studio`).
- Relay stub: `services/sse-relay/src/index.ts` (Bun.serve :12; /health,/health/redis,/events placeholder :47-56; ioredis ping-only). Not in docker-compose. Port 4001. `NEXT_PUBLIC_SSE_URL=http://localhost:4001` set, unconsumed.
- UI primitives available: alert-dialog, alert, avatar, badge, button, card, checkbox, command, dialog, dropdown-menu, input, label, popover, progress, scroll-area, select, separator, sheet, sidebar, skeleton, spinner, switch, table, textarea, toast, tooltip. NO tabs, NO chart (build tabs locally or add shadcn tabs primitive).
- Nav config: `components/layout/nav-config.ts` buildOrgNav(slug): Overview/Repos/Activity/Analytics + settings group. Org switcher absent; `[slug]/layout.tsx:92-93` passes orgSlug not org.name.
- Runs breadcrumb 404: `runs/page.tsx:105` links `/dashboard/${org.slug}/repos/${repo.id}` — no page exists there.
- Missing repos subroute list (all exist EXCEPT index page): analytics, ask, chat(+[sessionId]), issues, remediations, runs(+[runId]), settings(+guardrails).

---

## Phase 0 — Over-engineering cleanup

Apply appendix findings except #4 (keep sse-relay stub until P2 rebuild) and #17 (deferred to P10). For every deletion: grep importers first; fix or abort if importers found.

- [ ] **0.1** Finding 1: delete `ui/sidebar.tsx` shim → `animated-sidebar.tsx` → `shared-layout-bg.tsx` chain (verify zero external importers first). [-1208 ln]
- [ ] **0.2** Finding 2: create `apps/api/app/core/litellm.py` with `call_litellm_json(prompt, schema, fallback, *, model=None, system=None, temperature=0.2, org_id=None, repo_id=None, run_id=None, extra_metadata=None, api_key_override=None, enforce_budget=True, max_retries=3) -> tuple[result, meta]`. Single exp-backoff impl (Retry-After honored, 5xx retried, 404→/v1 fallback, 400→json_object downgrade), fence-strip parse + pydantic validate, returns fallback on final failure. MUST carry extension points for P1 (metadata+budget), P6 (api_key_override), P7 (model resolution) — do NOT refactor callers yet (P1 does).
- [ ] **0.3** Finding 3: delete orphan `ui/dropdown-menu.tsx`, `ui/data-table.tsx`, `ui/field.tsx` (verify zero importers).
- [ ] **0.4** Finding 5: remove root devDeps `@temporalio/worker`+`@temporalio/workflow` used only by infra/temporal smoke runner; keep ping-style verify using `@temporalio/client` (web owns it).
- [ ] **0.5** Findings 6,7,8,9,13,14,15: delete `packages/database/` shim, `sendDataExportEmail` (lib/email.ts:74), `lib/guardrails/engine.ts`, `log_streaming_workflow.py`, empty `apps/api/app/ai/`, `layout/user-nav.tsx` re-export, dead consts SCIM_PATCH_OP_SCHEMA + NOTIFICATION_CATEGORIES.
- [ ] **0.6** Findings 10,11,12: extract `signOutAndRedirect()` helper (dedupe mobile-nav/user-nav logout); drop third `formatRelativeTime` in session-sidebar (canonical `lib/utils/time.ts`); delete `closeRedisClient` (rate-limit.ts:109).
- [ ] **0.7** Finding 16: local-only `rm -rf services/sse-relay/dist` (gitignored anyway).
- [ ] **0.8** Verify: `uv run pytest` (all pass), root `bun run typecheck`, `bun test`, `bun run lint`. Fix fallout.
- [ ] **0.9** Commit: `chore(cleanup): apply epic-8 over-engineering appendix findings`

## Phase 1 — Five priority fixes (live bugs)

- [ ] **1.1 Status badge**: new `apps/web/src/lib/runs/status-meta.ts`: map all 21 statuses → `{label, variant: "default"|"secondary"|"destructive"|"outline", tone}` (e.g. destructive: auto_rejected/rejected/test_failed/paused_rogue_agent_rollback; secondary: queued/plan_generating/gate_a_checking/awaiting_approval/sandbox_provisioning/pr_opening/sandbox_teardown/cancelled/human_takeover/paused_budget_exceeded; default: executing/testing/pr_opened; outline: plan_generated/gate_b_checking/approved/completed — exact mapping at implementation). Use in run-review-view.tsx:194 + runs-list-view badges. VERIFY: open run detail for real runs in executing/approved/paused_rogue_agent_rollback/queued/plan_generating (14 exist) — badge renders correctly for each.
- [ ] **1.2 Repo landing page (full Task 120)**: create `dashboard/[slug]/repos/[repoId]/page.tsx` (server: fetch repo, ingestion status, latest runs count, open issues count) + `components/repos/repo-overview-view.tsx`: header w/ full name + existing `repo-status-badge.tsx`, link cards to analytics/ask/chat/issues/remediations/runs/settings, Start-AI-Run button (reuse POST `/runs` flow + role gate pattern from runs-list-view), Maintainer+-only Retry-Ingestion button calling existing `index/route.ts` POST. Fixes breadcrumb 404. VERIFY: navigate runs-page breadcrumb → landing renders with live repo data.
- [ ] **1.3 Cost hook diagnosis (live)**: `bun run infra:up`; `docker compose -f infra/docker-compose.yml logs litellm | grep -i hook`; confirm callback loaded. Probe: one manual /chat/completions WITH metadata.run_id pointing at a real run row → psql check agent_event_logs row landed. Document result in report. Root fix = 1.4 instrumentation next.
- [ ] **1.4 budget_caps issue_id**: drizzle generate migration: `issue_id uuid nullable REFERENCES issues(id) ON DELETE CASCADE`, partial unique `(org_id, issue_id) WHERE cap_type='per_issue' AND issue_id IS NOT NULL`. Update `litellm_hooks.py` budget pre-check (~:605-638): if cap_type='per_issue', match requires metadata.issue_id equality; per-issue cap must NOT fall back to repo-wide behavior. pytest cases: per-issue cap blocks matching issue, passes other issues. Migrate + commit.
- [ ] **1.5** NOTE: `_publish_progress` untouched here — replaced in P2.
- [ ] **1.6** Commit: `fix(epic8): status badges, repo landing page, per-issue caps (+cost hook diagnosis)`

## Phase 2 — Observability pipeline (Tasks 102–106)

- [x] **2.1 Migration**: `agent_event_logs` ADD `org_id uuid NULL REFERENCES orgs`, `repo_id uuid NULL REFERENCES repos`, indexes `(run_id)`, `(org_id, timestamp DESC)`. Regenerate drizzle types.
- [x] **2.2 Shared plumbing**: `apps/api/app/core/redis_pool.py` (lazy module-level `redis.asyncio.from_url(settings.REDIS_URL)`, shared decode_responses=True client); `apps/api/app/core/events.py`:
  ```python
  async def emit_event(conn, *, event_type, summary_text, actor_id=None,
                       run_id=None, org_id=None, repo_id=None,
                       cost_delta=Decimal("0")) -> dict:
      # INSERT ... RETURNING full row; publish json.dumps(row-serializable) to
      # f"run:{run_id}:events" best-effort (never raises into caller)
  ```
  Payload shape = exact DB row (camelCase? NO — snake_case keys matching GET route output; decide once and use everywhere).
- [x] **2.3 Swap all 11 sites** (audit table pins): run_planning.py:69-81,299-306 · run_gate_b.py:112-119 · run_execution.py:33-42,77-84 · run_testing.py:53-61 · run_publish.py:82-89,98-105 · run_agent.py:56-62 (**delete `_publish_progress` entirely**) · routers/runs_internal.py:58-63. Each site passes run/org/repo ids already in scope.
- [x] **2.4 litellm_hooks.py** (separate process, cannot import core): extend `record_agent_event_log_db` (:284-302) to also lazy-publish row JSON to `run:{id}:events` via module-level aioredis (best-effort try/except). Insert now ALWAYS fires when org metadata present (org_id column makes non-run costs storable); include org_id/repo_id columns.
- [x] **2.5 Relay rewrite** `services/sse-relay/src/index.ts`: ioredis duplicate conn `psubscribe run:*:events`; channel regex → runId; `/events?runId=&token=` validates HS256 token (jose, `SSE_TOKEN_SECRET` env) claims {runId, orgId} match query; headers text/event-stream + CORS origin localhost:3000; heartbeat comment line 15s; cleanup on close. Add Dockerfile + persistent service in infra/docker-compose.yml (port 4001, REDIS_URL + SSE_TOKEN_SECRET env).
- [x] **2.6 Token mint**: `lib/sse-token.ts` (sign/verify, jose HS256, 300s exp) + Next route `api/orgs/[orgId]/repos/[repoId]/runs/[runId]/events/token/route.ts` (session-auth + org membership, verify run belongs to repo/org before signing).
- [x] **2.7 Task 106 replay API**: `GET .../runs/[runId]/events/route.ts` — drizzle select where runId order timestamp asc limit 500, snake_case payload identical to publish shape.
- [x] **2.8 Task 104 hook**: `apps/web/src/lib/hooks/use-run-events.ts(runId)` — fetch backfill on mount → EventSource(token URL), dedupe by id, exponential reconnect (1s..30s cap), expose {events, connected, totalCost}.
- [x] **2.9 Task 105 component**: `components/runs/run-event-feed.tsx` — color per event_type map, auto-scroll (ref bottom unless user scrolled up), running Σcost_delta footer.
- [x] **2.10 E2E VERIFY (the bar)**: start relay (`bun run dev:sse` + compose) → trigger real run OR synthetic emit_event script → watch event appear in DB → redis (redis-cli PSUBSCRIBE) → curl -N relay SSE → rendered feed in UI. Kill relay mid-stream → restart → hook reconnects. Record evidence.
- [x] **2.11** Commit: `feat(observability): emit_event pipeline, SSE relay, useRunEvents, run feed (102-106)`

## Phase 3 — Snapshots fidelity + viewer (107–108)

- [ ] **3.1** `run_agent.py` snapshot: thread actual system prompt/user prompt/RAG chunks from `agent_loop._default_llm` call through activity return/context so `_record_step` stores real content + resolved model (match run_planning.py:85 fidelity). Update affected unit tests.
- [ ] **3.2 Viewer**: server-side snapshots query added to run detail page + `components/runs/context-snapshots.tsx` (expandable per step_number: system prompt pre, user prompt, chunk list w/ file paths linked, model, truncated rawLlmResponse w/ expand). VERIFY against 102 live rows incl. new-fidelity rows from a fresh triggered run.

## Phase 4 — Rerun (109)

- [ ] **4.1** Route `POST api/orgs/[orgId]/repos/[repoId]/runs/[runId]/rerun/route.ts` — withRole maintainer+, copy sourceRun.issueId/title/context → new run queued, optional body.modelName persisted on new run, `startRunWorkflow(newRunId)`. Button on run detail (maintainer+ visible). VERIFY: rerun a completed run → new workflow id `run-{newId}` in temporal + run advances past queued.

## Phase 5 — Costs & budgets UI (110–111)

- [ ] **5.1** Rotation: Temporal schedule `budget-period-rotation` daily (registered alongside worker in ingestion_worker.py) — resets current_spend=0, period_start=now for caps whose monthly boundary passed.
- [ ] **5.2 Dashboard** `dashboard/[slug]/settings/costs/page.tsx` + view: spend per repo/run (SQL agg over agent_event_logs.cost_delta via org_id/repo_id cols), remaining-vs-cap bars, 30-day series as CSS bars (no chart lib). Nav entry. VERIFY: trigger several instrumented LLM calls → chart shows nonzero data.
- [ ] **5.3 Caps UI** `dashboard/[slug]/settings/budgets/page.tsx` Owner-gated (server redirect non-owner + prove 403 via API as non-owner member): forms for three cap types (per_issue w/ issue picker), progress bars vs current_spend, warn ≥80%, edit/delete existing. VERIFY with real spend accrual.

## Phase 6 — BYOK (112–114)

- [ ] **6.1** Vault write method on SecretsManager (`set_secret_dict(path, data)`); routes `api/orgs/[orgId]/byok/route.ts` GET (providers configured — path refs only, never key material) + PUT (provider+key → vault write + upsert byok_keys row storing vault path) + DELETE `[provider]`. All withRole owner. Zod validation.
- [ ] **6.2 UI** `dashboard/[slug]/settings/keys/page.tsx` owner-gated: provider select (anthropic/openai), write-only key input, configured-provider list, delete confirm dialog.
- [ ] **6.3 Routing**: `core/litellm.py` resolves provider from model prefix (anthropic/_, openai/_) → `secrets_manager.get_byok_key(org_id, provider)` → non-empty ⇒ body.api_key override. TS sites: internal GET endpoint on FastAPI `api/internal/byok/{org_id}/{provider}` (verify_internal_api_secret) fetched+cached 300s by web lib, passed as apiKey to createOpenAI/embed client. Fix misleading comment `litellm_config.yaml:38`. VERIFY: seed real test-org key (init-vault.sh pattern) → trigger triage + chat → confirm upstream calls authenticated via BYOK (proxy logs / platform-key revocation probe), both sites.

## Phase 7 — Model selection (115–117)

- [ ] **7.1 Migration**: unique `(repo_id, provider, model_name)` on model_configs (or per exec-time schema read; goal = seed upsert becomes real). Fix seed.ts:141-159 onConflictTarget accordingly.
- [ ] **7.2 API**: `PUT api/.../model-config/route.ts` Maintainer+: {provider, modelName, isDefault?}.
- [ ] **7.3 Picker UI**: provider-grouped select w/ current marker + BYOK-available indicator (queries byok GET). Catalog = static const mirroring litellm_config.yaml models.
- [ ] **7.4 Wiring**: `core/litellm.py` resolution chain: explicit > run.model_name > model_configs(repo default) > settings.RUN_PLAN_MODEL (in-process 60s cache). Chat route drops unvalidated client bypass (:174-193) — requestedModel validated against allowed catalog else config default. Snapshots store resolved model name. VERIFY: set repo model ≠ default → trigger plan gen → runs.model_name + snapshot show configured model.

## Phase 8 — Dashboard pages (118–125)

- [ ] **8.1 (118)** Sidebar org switcher (dropdown listing memberships, switches active org) + fix `[slug]/layout.tsx:92-93` passing org.name.
- [ ] **8.2 (119)** Org overview wired to metrics + top-repos endpoints: stat cards, repo grid, zero-data states.
- [ ] **8.3 (120)** Verify-only (built P1).
- [ ] **8.4 (121)** Issues discoverability: nav entry (repo subnav), server pagination (?page= past 200 cap), `issues/[issueId]/page.tsx` detail route, Generate Plan action → POST /runs {issueId}.
- [ ] **8.5 (122)** Remaining sections: Gate B paused_rogue_agent_rollback UI (alert + actions mapped to existing signals — investigate resume path in run_workflow.py first), mount run-event-feed (P2) + snapshots tab (P3), render estimatedCost/totalCost props, PR link header (ADD prUrl/prNumber to page.tsx query first :72-85), budget-paused branch → signalRunWorkflow(resume_budget).
- [ ] **8.6 (123)** Runs list: add columns (issue title join, triggered-by, cost, duration, PR link), status filter (searchParams), server pagination past 100, interval refresh (10s router.refresh or lightweight poll) instead of frozen useState.
- [ ] **8.7 (124)** Repo settings tabs (build small Tabs local primitive or add shadcn tabs): General / Guardrails / Model Selection (P7 picker) / Danger Zone (move disconnect flow from connect view, add blast-radius clear action = PUT empty/null).
- [ ] **8.8 (125)** Start-run multi-step wizard (title → issue search/select → review) sending issueId; runs-list refetch post-start.
- [ ] **8.9** VERIFY each page against live data; screenshot-level evidence notes in report.

## Phase 9 — Cost estimation (126–127)

- [ ] **9.1** `apps/api/app/services/cost_estimator.py`: PRICING_TABLE per catalog model {input_per_1k_usd, output_per_1k_usd}; `estimate_run_cost(plan, model_name)` → per-step {min,max,total} from estimated_files/lines heuristic (tokens ≈ lines × K constant; `# ponytail:` ceiling note). Unit tests vs known pricing math.
- [ ] **9.2** Render: run-review-view estimatedCost per step + totalCost banner + remaining-budget line (computed server-side). VERIFY numbers appear for a seeded plan.

## Phase 10 — Remaining discrepancies

- [ ] **10.1** Seed fixtures: runs in awaiting_approval (w/ plan_generated event), test_failed (test_run event + rejectionReason), paused_rogue_agent_rollback (gate_b_rejected event). Reusable for future contributors.
- [ ] **10.2** Import split: standardize `@/db` barrel; fix 5 `@devorbyx/db` outliers (grep).
- [ ] **10.3** Full suite green: pytest + bun test + typecheck + lint. Final commit.

## Output

`EPIC-8-COMPLETION-REPORT.md` — per phase: built/fixed summary + verification evidence (commands run + observed outputs: streamed SSE sample, cost_delta rows per call site, badge screenshots-notes per status, BYOK-routed call proof).
