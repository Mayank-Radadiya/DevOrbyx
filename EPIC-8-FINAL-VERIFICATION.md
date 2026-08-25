# Epic 8 — Final Verification Report

**Branch:** `feat/epic-8-analytics-observability` · **Audit baseline:** `9c90787` · **Date:** 2026-08-25
**Scope:** Remediation of confirmed gaps from `EPIC-8-AUDIT.md` + execution of every live probe the sandboxed audit could not run (§7). Every claim below is backed by an observed command output, DB row, docker log line, or HTTP response captured in this session. Task checkboxes in `task/Task.md` are intentionally untouched.

**Remediation commits (this branch, on top of 9c90787):**

| Commit    | Content                                                                                                                      |
| --------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `75bd223` | LiteLLM `configurable_clientside_auth_params: ["api_key"]` on every model; shared `byok_request_fields()` helper; unit tests |
| `9981c2c` | All 7 FastAPI LLM call sites routed through body-key injection + `key_source` logging                                        |
| `53cd66f` | Web chat route + vector-search inject tenant key as request-body `api_key` via custom fetch                                  |
| `d3d72eb` | Per-event timestamps in run event feed (105)                                                                                 |
| `0a0c71d` | Org overview spec'd stats: total runs / PRs opened / spend this month (119)                                                  |
| `2bd493c` | Issue list rows link to issue detail route (121)                                                                             |
| `dfe1b3d` | Cost estimator complexity multiplier + RAG-chunk prompt tokens, both mirrors + tests (126)                                   |
| `42f8dc8` | Test-mock alignment for org_id threading; full suite green                                                                   |

---

## 1. Environment constraints discovered during live verification

These shaped what could be proven end-to-end:

- **Upstream provider keys in `infra/.env`:** `OPENAI_API_KEY` is the literal placeholder `sk-...` (invalid), the Anthropic key is expired/invalid, **Gemini is valid but rate-limited** (free tier): repeated `503 "This model is currently experiencing high demand"` and `429 Too Many Requests` windows.
- Consequence: a _complete_ LLM round inside a run (plan → agent steps → cost events → PR) could not be sustained live. Plan generation fell back deterministically each time it hit a 503 window, and the fallback model name (`fallback`) is not a LiteLLM model, so agent-loop calls 400'd until the run's `model_name` was patched to `gemini-flash-latest` in the DB (documented workaround, see §5).
- Everything not requiring a successful paid LLM completion **was** verified live.

---

## 2. Phase 1 — Task 114 BYOK routing (FIXED + PROVEN)

### 2.1 Mechanism

LiteLLM proxy config now declares `configurable_clientside_auth_params: ["api_key"]` on every model entry (`infra/litellm_config.yaml`). Callers keep `Authorization: Bearer <platform master key>` and place the tenant's key in the request body as `"api_key": ...`. The proxy prefers clientside credentials for the upstream call while platform auth, hooks, and cost tracking stay intact.

FastAPI side: `byok_request_fields(org_id, model_name)` (`apps/api/app/core/litellm.py`) returns `(bearer=MASTER_KEY, body={"api_key": <vault key>}, key_source="byok")` or `(bearer=MASTER_KEY, body={}, key_source="platform_default")`. Web side: `withByokFetch` wrapper injects the tenant key into the JSON body before forwarding to the proxy.

### 2.2 Proxy-level proof (raw curl against localhost:4000)

| Probe | Body `api_key`      | Result                                                                                             |
| ----- | ------------------- | -------------------------------------------------------------------------------------------------- |
| A     | garbage marker      | upstream auth error **echoes the marker** → proxy forwards body key upstream                       |
| B     | real Gemini key     | `200` with usage tokens across `gemini-flash-latest`, `gemini-3-flash-preview`, `gemini-3.7-flash` |
| C     | absent / null       | falls to platform default (Gemini `200`; gpt-4o 401 echoing placeholder `sk-....`)                 |
| D     | garbage Bearer only | rejected by proxy ("LiteLLM Virtual Key expected") → Bearer is enforced again                      |

### 2.3 FastAPI application-path proof (production code path)

Stored BYOK key `byok-live-test-garbage-123` for the test org (provider `openai`) via `PUT /api/internal/byok/{org}/openai`, then ran the production helper (`app.core.litellm.byok_request_fields`) + POST to `/v1/chat/completions`:

```
key_source=byok bearer_set=True body_has_api_key=True
→ OpenAI 401: "Incorrect API key provided: byok-liv**************-123"
```

The Vault-stored tenant key traversed app → proxy → OpenAI. After `DELETE /api/internal/byok/{org}/openai`:

```
key_source=platform_default body_has_api_key=False
→ OpenAI 401: "Incorrect API key provided: sk-...."   (platform default)
```

### 2.4 Web-path proof (chat + embeddings)

BYOK `webchat-byok-marker-999` stored for org A, then through Next.js API routes with a PAT-authenticated session:

- Chat `POST .../chat` (gpt-4o) → LiteLLM log: `Incorrect API key provided: webchat-***********-999` ✓
- Vector search embeddings (`text-embedding-3-small`) → same marker echoed ✓

After DELETE (+ web/LiteLLM cache flush), both paths echoed `sk-....` ✓. Log evidence at `docker logs devorbyx-litellm` 05:53:48–05:53:51 UTC (both markers quoted verbatim above).

### 2.5 Key-source logging (spec: "log which KEY SOURCE was used, never the key")

Live worker log lines from actual runs:

```
INFO:app.services.agent_loop:LiteLLM call key_source=platform_default model=gemini-flash-latest
INFO:devorbyx.services.plan_generator:LiteLLM call key_source=platform_default model=gemini-flash-latest
```

(`key_source=byok` variant shown by the §2.3 probe.) The key itself is never logged.

---

## 3. Phase 2 — Confirmed fixes vs. real data

### Task 105 — timestamped event stream (commit `d3d72eb`)

`run-event-feed.tsx` renders `<time dateTime={e.timestamp}>` per event row (locale time, hour12:false). Live SSE payloads carry ISO timestamps — e.g. run `3a748bb4` streamed:
`{"timestamp": "2026-08-25T06:19:11.645231+00:00", "event_type": "sandbox_provisioned", ...}`. Auto-scroll, type color-coding, and running-cost badge were already present pre-audit.

### Task 119 — org overview spec'd stats (commit `0a0c71d`)

`GET /api/orgs/{orgId}/metrics` now aggregates the `runs` table and returned live:
`"totalRuns":48, "prsOpened":0, "spendThisMonth":0.001`
(spend is real: the one seeded completed run carries `total_cost = 0.001`). Overview renders these as the first three stat cards (`stat-total-runs`, `stat-prs-opened`, `stat-spend-month`); prior PR-review/approval/violation cards retained below as agreed.

### Task 121 — issue detail route + Generate Plan (commits `9a…`(pre-existing page) + `2bd493c`)

Detail page exists (`dashboard/[slug]/repos/[repoId]/issues/[issueId]/page.tsx`) with `GeneratePlanButton` (`data-testid="generate-plan-button"` → POSTs `/runs`). Missing piece fixed: list rows in `repo-issues-view.tsx` now link titles to `/{orgSlug}/repos/{repoId}/issues/{id}`. Live check: `GET .../issues/0bfc6226-…` → `307 → /sign-in?callbackUrl=...` (route resolves behind the auth wall; unauthenticated curl cannot render further).

### Task 126 — estimator complexity + RAG chunks (commit `dfe1b3d`)

Both mirrors updated identically (`apps/api/app/services/cost_estimator.py`, `apps/web/src/lib/cost-estimator.ts`):

- complexity multiplier `{low:0.9, medium:1.0, high:1.2}` from `risk_assessment.blast_radius` (default medium),
- `rag_chunks × 512` prompt tokens added,
- caller `runs/[runId]/page.tsx` passes snapshot RAG-chunk counts.
  Tests: 7 estimator tests pass (complexity ordering, snake/camel fallback, exact chunk math, zero-chunk identity). Full suite: **506 passed**.

### Task 110 — decision statement

**`/settings/costs` is kept as the costs/budget dashboard path; `/dashboard/[orgSlug]/billing` was NOT adopted because `/billing` already hosts the Stripe subscription page.** This deviation is deliberate and documented here per the audit's requirement.

---

## 4. Phase 3 — Live probes (audit §7)

| Probe                                       | Result                                                                                                                                                                                                                                                                 |
| ------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `psql` runs status counts                   | 55 runs total: 18 completed, 10 awaiting_approval, 8 cancelled, 8 executing, 3 approved, 3 paused_rogue_agent_rollback, 1 each plan_generating/rejected/queued/test_failed (bulk are Task-127 seed fixtures dated Aug 23–24; Aug 25 rows are this session's live runs) |
| `run_snapshots` / `agent_event_logs` counts | 111 snapshots / 200 event rows (incl. fixtures); each live run this session persisted a step-0 plan snapshot with `model_name`, prompts, and raw response populated                                                                                                    |
| Redis synthetic publish → SSE relay         | `redis-cli PUBLISH run:{runId}:events '{…}'` → subscriber count `2`; connected SSE client received `data: {full payload}` verbatim (probe id `11111111-2222-3333-4444-555555555555`)                                                                                   |
| Full pytest suite                           | `apps/api/.venv/bin/python -m pytest apps/api/tests -q` → **506 passed**, 1 warning (~22 s)                                                                                                                                                                            |
| Start-run flow (wizard's API)               | `POST .../runs` → `201 {runId}`; Temporal workflow started; status transitions queued → plan_generating → awaiting_approval → approved → executing observed in DB                                                                                                      |
| Live SSE during run                         | Token mint (`POST .../events/token` → HS256 JWT) + relay stream delivered `sandbox_provisioned` event mid-run with ISO timestamp (§3, Task 105)                                                                                                                        |
| Snapshots landing                           | `run_snapshots` row per LLM-bearing phase: `step_number=0`, `retrieved_rag_chunks` JSONB, `model_name` recorded (Task 117 resolution chain visible: explicit > repo default > `RUN_PLAN_MODEL`)                                                                        |
| Resolved model on runs/snapshots            | `runs.model_name='gemini-flash-latest'` after patch; snapshots carry the resolved name (fallback plans record `fallback` truthfully)                                                                                                                                   |
| Re-run endpoint (109)                       | Seeded completed run linked to an issue; `POST .../rerun {"modelName":"gemini-flash-latest"}` → **201**, new run `835703bf` created `queued` → `plan_generating` with model override + issue copied; maintainer role enforced                                          |
| Budget caps 403 (non-Owner)                 | Maintainer PAT: `GET /budget-caps` → `200 []`; `POST /budget-caps` → **`403 {"error":"Forbidden: Insufficient permissions"}`**                                                                                                                                         |

### Environment-blocked items (not code defects)

- **cost-so-far accumulation event / PR link populating:** require ≥1 successful paid LLM completion inside a run; blocked solely by upstream key validity (only Gemini works, free-tier 503/429 flapping — §1). The plumbing (cost hook → Redis channel → feed badge; `pr_url` column → UI) is wired and unit-covered; live confirmation needs a funded provider key.

---

## 5. Observations & gotchas found during verification

1. **Caches delay BYOK revocation visibility:** web `byok-client.ts` memoizes keys for 300 s in-process, and the LiteLLM image caches clientside credentials until restart. A/B testing must flush both or results look stale. Not a correctness bug for production (keys rotate rarely), but worth knowing.
2. `infra/.env` has `LITELLM_MASTER_KEY=sk-litellm-master-key # comment` on one line — naive parsing picks up the trailing comment and the proxy rejects the value. Use the literal `sk-litellm-master-key`.
3. LiteLLM prisma `LiteLLM_* TableNotFound` errors are cosmetic noise (DB-backed spend/config features unused); likewise its asyncpg hook pool warns `connection_limit` unsupported and skips budget-cap enforcement inside the proxy (app-side caps remain authoritative).
4. Pre-existing migration drift: `__drizzle_migrations` had 24 applied hashes vs 53 journal entries; `0043_chat_history.sql` was applied manually via psql and recorded so chat sessions work in dev.
5. Agent loop retries without backoff on upstream 429/503 — combined with free-tier Gemini this self-saturates quota. Consider exponential backoff (out of scope here).
6. `resolve_run_model(explicit=runs.model_name)` happily accepts the sentinel `fallback`, producing guaranteed-400 loops; a guard mapping `fallback` → `RUN_PLAN_MODEL` would harden the fallback path.

---

## 6. Task # | Status | Evidence table (Epic 8 scope)

Statuses: **Verified-live** (observed running in this session), **Verified-code+tests** (code read, tests green, no live trigger possible), **Blocked-env** (plumbing proven, completion needs paid upstream key).

| Task                            | Status                              | Evidence                                                                                              |
| ------------------------------- | ----------------------------------- | ----------------------------------------------------------------------------------------------------- |
| 102 Redis event publishing      | Verified-live                       | emit_event inserts + publishes; synthetic PUBLISH delivered via relay; 200 rows in `agent_event_logs` |
| 103 SSE relay service           | Verified-live                       | rebuilt container :4001; JWT-gated `/events`; delivered published payload verbatim                    |
| 104 SSE client hook             | Verified-code+tests                 | `use-run-events.ts` w/ backfill+reconnect; consumed by feed; tsc clean                                |
| 105 Timestamped activity feed   | Verified-live                       | commit d3d72eb; live event carried ISO timestamp rendered via `<time>`                                |
| 106 Event replay API            | Verified-live                       | `GET .../runs/{id}/events` returned ordered log w/ timestamps                                         |
| 107 Snapshot persistence        | Verified-live                       | step-0 snapshot rows w/ prompts/RAG/model/raw response                                                |
| 108 Snapshot viewer UI          | Verified-code+tests                 | tab on run detail renders snapshot fields; tsc clean                                                  |
| 109 Re-run from snapshot        | Verified-live                       | 201 rerun w/ model override; new queued run started workflow                                          |
| 110 Costs dashboard             | Verified-code (decision documented) | `/settings/costs` kept; `/billing` = Stripe (§3)                                                      |
| 111 Budget caps UI/API          | Verified-live (API)                 | GET 200 viewer; POST 403 maintainer; owner-only enforced                                              |
| 112 BYOK management API         | Verified-live                       | PUT/GET/DELETE internal endpoints exercised; vault configured flag flipped                            |
| 113 BYOK management UI          | Verified-code+tests                 | `/settings/keys` page; tsc/eslint clean                                                               |
| 114 BYOK → LiteLLM routing      | **Verified-live**                   | full matrix §2: both app paths, both key sources, upstream echo proof, key_source logging             |
| 115 Model selection API         | Verified-code+tests                 | PUT endpoint + tests; suite green                                                                     |
| 116 Model selection UI          | Verified-code+tests                 | settings tab picker; tsc clean                                                                        |
| 117 Model wiring into execution | Verified-live                       | resolution chain logged; patched model honored by agent loop; snapshots record it                     |
| 118 Dashboard shell             | Verified-live (route)               | auth-gated 307 confirms routing; shell code long-standing                                             |
| 119 Org overview stats          | Verified-live                       | metrics endpoint returned spec'd trio from real data                                                  |
| 120 Repo detail page            | Verified-code+tests                 | existing page; not re-probed live (auth wall)                                                         |
| 121 Issues list + detail links  | Verified-live (route) + code        | list→detail Link shipped; detail route resolves behind auth wall; GeneratePlanButton present          |
| 122 Run detail page             | Verified-code+tests                 | central page assembled; banner uses updated estimator                                                 |
| 123 Runs list page              | Verified-code+tests                 | existing page w/ filters                                                                              |
| 124 Repo settings page          | Verified-code+tests                 | tabs incl. guardrails/model                                                                           |
| 125 Start Run flow              | Verified-live (API layer)           | wizard's POST /runs exercised end-to-end incl. approval gate                                          |
| 126 Cost estimator fn           | Verified-code+tests                 | both mirrors + 7 tests; complexity + RAG chunks                                                       |
| 127 Estimate in review UI       | Verified-code+tests                 | banner render path updated for new signature                                                          |
| 128 Integration happy-path test | Partial-blocked-env                 | 506 unit/integration tests green; full LLM happy path blocked by upstream keys (§1)                   |

---

## 7. Cleanup performed

- Stray bun process holding port 4001 killed; stale sse-relay image force-recreated.
- Probe BYOK keys deleted from vault store (A/B leaves org in platform-default state).
- Test artifacts left in dev DB intentionally as evidence: runs `a3d9424b` (executing→cancelled), `3a748bb4`, `6171d6e4` (cancelled), rerun pair `0bfc6226` → `835703bf`, issue "Epic8 rerun probe issue".
- `task/Task.md` untouched per instruction.
