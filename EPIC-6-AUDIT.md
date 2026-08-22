# Epic 6 Audit — Tasks 59–66 (AI Features)

Branch: `feat/epic-6-ai-features-ask-summaries-triage` (vs `origin/main`, merge-base fcb8591, 90 files / +14,547)
Audit date: 2026-08-22 · Verification pass, report-only.

**Method caveat:** performed as static verification with file:line evidence. Live runs (real Ask query, real triage call, webhook redelivery, cross-tenant probe) were **not** executed — they mutate DB / spend tokens and were blocked during the audit phase. High-stakes claims below are backed by source + existing tests; runtime proofs are listed under _Pending Runtime Checks_.

## Summary

| Task | Title                       | Status | Reason                                                                                                                                                                                                                                |
| ---- | --------------------------- | ------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 59   | RAG retrieval function      | ✅*    | `repo_id = $1` inside SQL WHERE (not post-filter), `<=>` matches `vector_cosine_ops` HNSW index, query embedded via LiteLLM proxy. *Static verify only                                                                                |
| 60   | Ask Project API endpoint    | ⚠️     | Exists as `/api/orgs/[orgId]/repos/[repoId]/chat`; genuinely streamed; **but `withRole("viewer")` lets Viewers in (spec: Contributor+)**; no query/response event logged                                                              |
| 61   | Ask Project chat UI         | ❌     | No page/component exists anywhere; `/chat` endpoint has zero client callers (orphaned backend)                                                                                                                                        |
| 62   | AI commit summary generator | ❌     | Function doesn't exist in api or web; nothing turns diffs into what/why/impact                                                                                                                                                        |
| 63   | AI PR summary webhook       | ⚠️     | `pull_request.opened/synchronize` IS wired via shared validated router → Temporal PRReviewWorkflow posting idempotent GitHub **reviews** — different feature than spec'd summary-comment; no per-repo toggle; result not stored in DB |
| 64   | AI issue triage function    | ⚠️     | Strong validation (strict json_schema + Pydantic + safe fallback), proxy call, cost logged, RAG correctly scoped; **output schema ≠ spec** (classification/priority/labels vs `{type,difficulty,likely_files,confidence}`)            |
| 65   | AI issue triage automation  | ⚠️     | Genuinely-new gate + Temporal dedupe + idempotent comment verified statically; `issues.ai_triage` persisted; **no enable/disable flag exists** — runs unconditionally for every active repo, always comments                          |
| 66   | Issue triage display        | ❌     | No issues list view, badges, or filters exist in the dashboard at all                                                                                                                                                                 |

## Per-task findings

### Task 59 — RAG retrieval function — ✅*

- **Cross-tenant scoping:** `repo_id = $1` is a WHERE clause **inside the SQL** (`apps/api/app/retrieval/search.py:68-69`, `:94`) — filtering happens in the query, parameterized, not by discarding results afterward.
- **Operator ↔ index consistency:** `ORDER BY embedding <=> $2::vector` (`search.py:95`) matches the HNSW `vector_cosine_ops` index (`packages/db/src/migrations/0013_overconfident_lucky_pierre.sql:15`; tuned rebuild `0017_enterprise_scale.sql:29`; `schema.ts:527`). No `<->` anywhere in app code.
- **Query embedding via proxy:** `embed_query` → `call_litellm_embeddings` (`search.py:40`) → httpx POST `${LITELLM_PROXY_URL}/embeddings`, Bearer `LITELLM_MASTER_KEY` (`embedder.py:215-221`). User-typed queries get the same redaction pre-hook as every other egress — no exemption.
- Top-k with scores/paths/metadata, configurable k default 10 (`search.py:24`). Exposed at `POST /api/internal/repos/{repo_id}/search`, gated by `verify_internal_api_secret` dependency (`routers/search.py:15-19`).
- \*Live cross-tenant probe (decoy embeddings in Repo B scoring high on a Repo A query) not yet run — see Pending Runtime Checks.

### Task 60 — Ask Project API endpoint — ⚠️

- Spec path `POST /api/repos/:repoId/ask` does not exist. De-facto equivalent: `apps/web/src/app/api/orgs/[orgId]/repos/[repoId]/chat/route.ts` (org membership + active repo validated `:48-64`).
- **ROLE GATE VIOLATION:** `route.ts:41` uses `withRole("viewer", ...)`. Role ladder is owner > maintainer > contributor > viewer (`lib/rbac.ts:11-14`), so **Viewers get 200, not 403**. Spec requires Contributor+.
- **Streaming is real:** `streamText()` + `stream.toDataStreamResponse()` (`:118-124`) — incremental AI SDK data stream, not buffered-and-labeled.
- Egress via proxy: `createOpenAI({ baseURL: ${LITELLM_PROXY_URL}/v1 })` (`:96-110`). Pre-hook redaction applies.
- **Logging gap:** spec says log query+response as an event. Route logs only `console.error` on stream-init failure (`:127`); nothing app-side lands in `agent_event_logs` (cost events still recorded proxy-side). Silver lining: no pre-redaction query text hits app logs either. Net effect: missing audit trail, not leaked audit trail.
- Retrieval wiring: `fetchRagContext` (`lib/chat/rag.ts:20-42`) → internal search endpoint, X-Internal-Secret header, fails safe to `[]`; citations formatted into system prompt (`lib/chat/prompt.ts:17-43`) but no UI consumes them (Task 61).

### Task 61 — Ask Project chat UI — ❌

- No `/dashboard/[orgSlug]/repos/[repoSlug]/ask` page, no chat/streaming/citation component anywhere. Dashboard `[slug]` contains only: `page.tsx`, `layout.tsx`, `settings/`, `settings/guardrails/`, `repos/connect/`.
- Zero client-side fetchers of `/api/.../chat` — backend fully orphaned. Incremental-render / citation-match / UI-role-gate checks are moot until something exists to check.

### Task 62 — AI commit summary generator — ❌

- No such function in `apps/api` or `apps/web` (zero relevant "summar" hits). Nothing ingests a git diff into what/why/impact.
- Cost-logging infrastructure exists globally (proxy success hook) but there is no call site to log for.

### Task 63 — AI PR summary webhook integration — ⚠️

- **The previously-flagged trigger gap is closed on this branch.** Single receiver `api/github/webhooks/route.ts`: HMAC-SHA256 constant-time verification over raw body (`:65-71`), fast-ack via `after()`/voided promise (`:96-105`), dispatched once through `webhook-router.ts:35-37` → `handlePullRequestEvent` (`lib/webhooks/pull_request.ts:157`). No second webhook entry point; signature validation solved exactly once.
- Repo resolved by `githubRepoId`, inactive repos ignored (`pull_request.ts:206-239`); enqueues `startPRReviewWorkflow` with deterministic wid `pr-review-${repo_id}-${pr_number}`.
- **FEATURE MISMATCH:** implements AI code **review** (diff fetch → sanitize/truncate → RAG + guardrails prompt → structured verdict → Octokit review APPROVE/REQUEST_CHANGES/COMMENT via `/api/internal/github/pulls/review`), not the spec'd auto-summary comment.
- Publish is idempotent: lists existing reviews, skips identical body on same commit SHA (`pulls/review/route.ts:123-157`).
- ❌ No per-repo on/off toggle exists (migration 0020 adds only `guardrails`; no toggle column on `repos`).
- ❌ Result not persisted in DB — GitHub-only (no INSERT/UPDATE in `activities/pr_review.py` or the publish route).

### Task 64 — AI issue triage function — ⚠️

- Flow: `triage_issue` (`services/issue_triage.py:312`) → `build_system_prompt(repo_id…)` [guardrails + RAG] → `call_litellm_triage` (`:118`) → httpx POST `${LITELLM_PROXY_URL}/chat/completions` (`:136-137`, `:175`).
- **Structured output genuinely enforced:** `response_format: json_schema, strict:true` (`:151-158`), graceful `json_object` fallback on HTTP 400, retries on 429/5xx/network, then `IssueTriageResult.model_validate` (`:214`); malformed output → retry → deterministic `create_safe_fallback_triage`. Garbage does not propagate downstream.
- **RAG scoping correct at this call site:** `build_system_prompt` threads `repo_id` into `search_repository` (`services/context_assembler.py:120-122`, `:147`); `repo_id` originates from the DB row resolved via `githubRepoId` in the webhook handler — not attacker-controlled input.
- **SCHEMA MISMATCH:** actual output = `{classification: bug|feature_request|question|spam|other, suggested_labels[], priority: low|medium|high|critical, missing_information[], initial_response, potential_culprit_files[]}` (`schemas/issue_triage.py:27-53`). Spec'd `{type: bug|feature|docs|chore, difficulty: easy|medium|hard, likely_files[], confidence}` fields do not exist — no confidence number to range-check, and Task 66's planned type/difficulty/confidence filters would have no matching data model.
- Cost: metadata `{org_id, repo_id, issue_number, issue_id}` rides the request (`:159-165`); LiteLLM `async_success_hook` persists `response_cost` → `agent_event_logs.cost_delta`, `runs.total_cost`, `budget_caps.current_spend` (`infra/litellm_hooks.py:640-697`).

### Task 65 — AI issue triage automation — ⚠️

- **Only genuinely new issues fire triage:** pre-upsert existence check yields `isGenuinelyNew` (`webhooks/issues.ts:270-288`); enqueue iff `action === "opened" && isGenuinelyNew && savedIssue?.id` (`:334`).
- **Redelivery protection (static):** duplicate delivery sees the existing row and skips; plus Temporal dedupe — deterministic wid `issue-triage-${repo_id}-${issue_number}` with `ALLOW_DUPLICATE_FAILED_ONLY` raises `WorkflowAlreadyStarted` on concurrent/repeat starts and returns the handle (`workflows/issue_triage.py:130`, `:144-154`). This also closes most of the pre-check/upsert TOCTOU race window.
- **Persistence:** `UPDATE issues SET ai_triage = $1::jsonb … WHERE (id = $2) OR (repo_id = $3 AND github_issue_number = $4)` (`activities/issue_triage.py:19-24`). Minor slop: when `issue_id` is None it falls back to `repo_uuid` for the id arm (`:40`) — matches nothing in `issues`, harmless but confusing.
- **Comment idempotency:** internal publisher lists existing comments and marker-skips duplicates before `createComment` (`api/internal/github/issues/triage/route.ts:90-125`); labels applied after.
- ❌ **Enable/disable flag does not exist.** It is checked neither before running triage nor before posting — the feature is always-on for every active repo, contradicting "when the repo has triage enabled."

### Task 66 — Issue triage display — ❌

- Absent: no issues list view under the dashboard, no badge components, no filters, zero readers of `ai_triage`/`aiTriage` in web src. NULL-`ai_triage` rendering behavior unverifiable until the view exists.

## Cross-cutting verdicts

### 1. Redaction Gate Integrity — PASS (one minor leak)

Every LLM egress path in the epic routes through the LiteLLM proxy:

| Path                             | Evidence                                                                                                 |
| -------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Query embedding (Tasks 59/60/64) | `embedder.py:215-221` → `$LITELLM_PROXY_URL/embeddings`                                                  |
| Triage chat (64/65)              | `issue_triage.py:136-137`, `:175` → `/chat/completions`                                                  |
| PR review chat (63)              | `activities/pr_review.py:149-155`, `:175` → `/chat/completions` (inline duplicate of the triage pattern) |
| Ask chat (60)                    | `chat/route.ts:96-110` → `@ai-sdk/openai`, `baseURL=${LITELLM_PROXY_URL}/v1`                             |

No direct provider SDK calls or hardcoded provider URLs found (swept `apps/api` + `apps/web`, excluding tests/node_modules).

- Pre-call enforcement: `SecretRedactionHook.async_pre_call_hook` redacts `messages`/`prompt`/`input` before provider dispatch (`infra/litellm_hooks.py:480`, `:605-638`); registered in `infra/litellm_config.yaml:57-58`; mounted into the litellm container (`infra/docker-compose.yml:161-163`).
- Cost logging is centralized proxy-side post-success (`litellm_hooks.py:640-697`) → `agent_event_logs.cost_delta`, `runs.total_cost`, `budget_caps.current_spend` — covers embeddings too, which satisfies "log cost" for Tasks 62/64 wherever calls actually happen.
- **MINOR LEAK:** `services/issue_triage.py:324-330` logs `title[:50]` — raw, pre-redaction user text into application logs (50 chars). Cheap fix: log length or hash.
- Inverse observation: Task 60's endpoint logs nothing app-side, so its query/response audit trail simply doesn't exist — a spec gap, not a leak.

### 2. RAG Scoping Integrity — PASS (static verification)

- Single choke point: `search_repository` embeds `repo_id = $1` in the SQL itself (`retrieval/search.py:69`, `:94`) — tenant isolation is in-query and index-compatible, so one fix propagates to every consumer by construction.
- Call sites verified:
  - `routers/search.py:39-45` — path param, internal-secret gated.
  - `services/context_assembler.py:121-122`, `:147` — feeds **both** `triage_issue` (Task 64) and the PR review activity (Task 63-as-built).
  - `web/src/lib/chat/rag.ts:32-42` — internal endpoint called with the org-ownership-validated repo UUID (`chat/route.ts:48-64`).
- Operator class consistent end-to-end: `<=>` ↔ `vector_cosine_ops` (migrations 0013/0017, schema.ts:527); no `<->` in app code.
- Caveat: live two-repo leakage probe not yet run; `tests/test_search.py:288` asserts the scoping SQL text, but a runtime probe should precede production trust.

### 3. PR Webhook Trigger Gap — CLOSED (wiring), FEATURE DIVERGENT

`pull_request.opened/synchronize` **is** wired today: single validated receiver → shared router → Temporal `PRReviewWorkflow`. The Epic 4 concern (push/issues/installation only) does not apply to this branch; signature validation and fast-ack exist exactly once; no duplicate receiver was built. What remains divergent is semantics, not plumbing: it drives AI code review rather than the spec'd summary-comment, persists nothing to the DB, and has no toggle.

## Discrepancies (Task.md checkbox vs reality)

1. **All eight Epic 6 checkboxes are unchecked** (`task/Task.md:142-158`) while Tasks 59, 64, 65 are substantially implemented and 63 partially (as a different feature). Reality is ahead of the document.
2. **Working brief ≠ repo Task.md.** The plan doc header reads _"Spec: Task Brief Task 63 — Build Pull Request AI Review Workflow"_ (`docs/superpowers/plans/2026-08-22-task-63-pr-review-workflow.md`) versus Task.md Task 63 "AI PR summary webhook integration". Commit messages show the same drift: "(Task 61)" = guardrails UI (Task.md 61 = Ask UI); "(Task 65)" = GitHub feedback publisher (Task.md 65 = triage automation). Implementation tracked an older/divergent task list — anyone reconstructing status from current Task.md will mis-map the work.
3. Branch name promises `ask-summaries-triage`; ask UI and commit summaries are absent.
4. Workflow/activity docstrings say "(Task 64)" for the whole triage pipeline that v4 splits across 64/65. Cosmetic.

## Pending Runtime Checks (before sign-off)

1. **Cross-tenant retrieval probe:** seed decoy embeddings in Repo B scoring highly for a Repo A query; assert zero B rows returned.
2. **Webhook redelivery replay:** deliver identical `issues.opened` twice; assert one triage run, one comment.
3. **Canary secret e2e:** paste canary into chat query + issue body; assert provider receives redacted text and canary appears nowhere in `agent_event_logs` or app logs.
4. **Role gate:** after fixing `withRole("viewer")` → Contributor+, assert Viewer gets 403 on the chat route.
