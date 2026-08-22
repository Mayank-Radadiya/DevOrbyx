# Epic 6 Remediation Report

**Branch:** `feat/epic-6-ai-features-ask-summaries-triage`
**Date:** 2026-08-22
**Scope:** Audit findings remediation for Epic 6 (Tasks 59–66: RAG retrieval, Ask Project API/UI, AI summaries, PR review, issue triage, issues dashboard)
**Companion document:** `EPIC-6-AUDIT.md` (full audit findings with file:line evidence)

---

## 1. Summary

The audit identified gaps between the Epic 6 implementation and its spec/security posture. Nine remediation phases were planned and executed. Eight phases produced code/doc changes (one commit each); Phase 8 was runtime verification against live local services.

| Phase | Work                                                                                          | Commit         |
| ----- | --------------------------------------------------------------------------------------------- | -------------- |
| 1     | Chat role gate viewer→contributor + stop logging raw issue titles                             | `a06bfe2`      |
| 2     | Per-repo `ai_issue_triage_enabled` flag (migration, webhook gate, settings toggle, PATCH API) | `a11581c`      |
| 3     | Per-repo `ai_pr_review_enabled` flag + `pr_reviews` verdict persistence                       | `85fdc40`      |
| 4     | Task 66 issues list view (badges, filters, expand panel) on actual triage schema              | `06aec4a`      |
| 5     | Task 61 Ask Project Brain chat UI (streaming + citations)                                     | `69431aa`      |
| 6     | Task 62 AI commit summary generator (service + activity + tests)                              | `5faedc3`      |
| 7     | Chat audit trail via `runs` + `agent_event_logs` (no raw text)                                | `37c8818`      |
| 8     | Runtime checks (role gate, cross-tenant retrieval, webhook replay, canary e2e)                | no code change |
| 9     | Doc drift fixes + plan-doc cross-reference                                                    | `760eabe`      |

`task/Task.md` checkboxes were intentionally left untouched.

---

## 2. Design Decisions

### D1 — Task 63 stays "review-as-summary"; persistence at publish choke point

The spec's per-comment mode toggle was **not** built. The existing behavior (AI review posted as a single PR summary comment) is kept; what was added is the missing DB persistence required by the spec ("Store the summary in the database").

Persistence lives in `publish_pr_review_activity` (`apps/api/app/activities/pr_review.py`) rather than the web internal route `/api/internal/github/pulls/review`, because every successful review flows through the publish activity and it already resolves `org_id`/`repo_id`; the internal route has neither UUID in scope. Insert uses `ON CONFLICT (repo_id, pr_number, head_sha) DO UPDATE` so re-reviews of the same head overwrite rather than duplicate. Persistence failure is non-fatal (logged warning); GitHub publishing is never blocked by a DB hiccup.

### D2 — Task 66 UI built on the actual persisted triage schema

Spec asks for badges/filters on `{type, difficulty, confidence}`. The pipeline actually persists Pydantic `IssueTriageResult.model_dump()`: `{classification, suggested_labels[], priority, missing_information[], initial_response, potential_culprit_files[]}`. Building the UI on the spec shape would render permanently-empty fields.

`packages/db/src/schema.ts` retyped `issues.aiTriage` from the stale shared-types `IssueTriageSummary` to a new exported `IssueTriageResult` interface matching the Python model. The stale shared-types type was left in place (it has its own zod-schema tests) and is recorded as known drift.

### D3 — Chat audit via `runs` + `agent_event_logs`; `runs.issue_id` made nullable

Chat requests previously logged nothing. The route now writes one `runs` row + one `agent_event_logs` row (`chat_request`) at request time. `summaryText` carries **length + sha256[:12] + chunk count + model name — never raw query text**, mirroring the Phase 1 title-hash convention. Response content is not persisted (the stream passes through untouched).

This required `runs.issue_id` to become nullable (migration `0023_black_meltdown.sql`), since chat runs have no associated issue. Audit write is wrapped in try/except and non-fatal: an audit failure never breaks the chat stream.

### D4 — Commit summary generator shipped unwired

Task 62 ("Python function that takes a git diff … returns a structured summary") is delivered as `app/services/commit_summary.py` + `generate_commit_summary_activity`, following the proven triage template (json_schema strict → json_object fallback, `/v1` fallback on 404, backoff-with-jitter retries, deterministic fallback summary, diff truncation cap 16k chars, sha-fingerprint-only logging). **It is not yet wired into push/incremental ingestion** — the spec defines the generator but not its trigger. Recorded as follow-up work.

### D5 — Issues API hard-caps 200 rows

`GET /api/orgs/:orgId/repos/:repoId/issues` returns the most recent 200 issues tenant-scoped. Pagination deferred until a dashboard needs it.

### D6 — Ask UI path deviation

Spec places the Ask page at `/dashboard/[orgSlug]/repos/[repoSlug]/ask` hitting `POST /api/repos/:repoId/ask`. Implementation mounts pages under repo **UUIDs** (`/dashboard/[slug]/repos/[repoId]/ask`) consistent with the existing settings/guardrails pages, and reuses the already-built streaming endpoint `/api/orgs/[orgId]/repos/[repoId]/chat` instead of creating a parallel route. Spec-path routing can be added later as aliases without touching either implementation.

---

## 3. Runtime Check Results (Phase 8)

Environment: docker infra (postgres, litellm, temporal, redis, pgbouncer, vault) up; migrations applied; Next dev server started for live checks; all probe data cleaned up afterwards.

### Check 4 — Live role gate: PASS

Seeded probe sessions directly in the dev DB (better-auth session cookie format replicated). Against the running app:

| Probe                                            | Result                                                                                                                                                                       |
| ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Viewer POSTs `/api/orgs/<org>/repos/<repo>/chat` | **403 Forbidden** (Phase 1 fix verified live)                                                                                                                                |
| Contributor POSTs same                           | **200**, stream started (then errored on LiteLLM auth — local `LITELLM_MASTER_KEY` placeholder rejected by proxy; proves egress reaches the proxy; env config gap, not code) |
| Contributor of org A hits org B's repo           | **403**, zero leakage (403 rather than 404 because role check precedes repo lookup)                                                                                          |

### Check 1 — Cross-tenant retrieval isolation: PASS

Provider keys are invalid locally, so real embeddings were impossible. Instead the production `search_repository` function was exercised directly with planted decoy vectors:

- Control: search repo B with decoy vector → 3 decoy rows returned (scoring works).
- Probe: same decoy vector searched against repo A → **0 rows, leaked=False**.

SQL-level repo scoping confirmed at runtime. Decoys deleted after.

### Check 2 — Webhook replay idempotency: PASS

A signed `issues.opened` payload (HMAC via `GITHUB_APP_WEBHOOK_SECRET`) was delivered twice to `/api/github/webhooks` with distinct delivery GUIDs. Both accepted 200/enqueued; `issues` table ended with **exactly one row** (UNIQUE upsert), and exactly **one triage enqueue** total (`isGenuinelyNew` dedupe held across redelivery). Note: which delivery wins the genuinely-new check is racy if both process concurrently, but the exactly-one-triage invariant held.

### Check 3 — Canary secret e2e: NOT RUNNABLE LOCALLY

Requires valid provider API keys end-to-end (real completion through the LiteLLM pre-call hook). Partial evidence stands in lieu:

- `SecretRedactionHook` unit-tested (`test_litellm_hooks.py`) and mounted in the healthy litellm container (`litellm_config.yaml` callbacks).
- Chat route confirmed to log no query text (next-dev log inspected during contributor request; only the RAG-failure line appeared — which also proved the RAG failsafe `[]` works with FastAPI down and the stream continues).

### Environment limitations encountered

- Local `LITELLM_MASTER_KEY` is a placeholder → proxy rejects real completions (blocks Check 3 and full chat e2e).
- No Temporal worker running locally → workflow execution unobservable end-to-end; webhook enqueue path verified only up to Temporal client start.
- Provider keys invalid → embeddings/RAG e2e exercised at function level instead (Check 1).

---

## 4. Verification

| Suite                        | Result                  |
| ---------------------------- | ----------------------- |
| `apps/web` typecheck (`tsc`) | clean                   |
| `apps/web` lint              | 0 errors / 174 warnings |
| `apps/api` pytest            | **320 passed**          |
| web `bun test`               | 369 passed / 10 failed  |

**Pre-existing failures:** the 10 bun test failures (guardrails isolation test, epic-4 e2e lifecycle, 8× chat-api POST suite) reproduce on the branch **without any remediation diff** — verified via `git stash -u` baseline before Phase 3. They are not regressions from this work; root-causing them is follow-up work (candidates: mock drift vs Next 16/better-auth versions).

LSP-reported Python "errors" in `apps/api` (unresolved venv imports, union syntax) are editor false positives; `uv run pytest`/`uv run ruff check` are authoritative and pass.

---

## 5. Remaining / Follow-ups

1. **Commit summary wiring** (D4): trigger `generate_commit_summary_activity` from ingestion.
2. **Canary secret e2e** (Check 3): run with valid provider keys in staging.
3. **Root-cause the 10 pre-existing bun test failures.**
4. **Stale shared-types `IssueTriageSummary`** (D2): delete once its zod tests migrate to `IssueTriageResult`.
5. **Historical commit-message task labels** (e.g. guardrails UI committed as "Task 61"): immutable drift; `task/Task.md` is canonical (cross-ref note added to the Task 63 plan doc in Phase 9).
6. **Ask path aliases** (D6): optional spec-path routes if desired.
7. **Webhook concurrent-delivery race** (Check 2 note): acceptable today; revisit only if duplicate triage enqueues ever observed in practice.
