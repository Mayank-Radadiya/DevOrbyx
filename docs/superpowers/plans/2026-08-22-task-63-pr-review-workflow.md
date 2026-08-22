# Task 63: Build Pull Request AI Review Workflow Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement the GitHub `pull_request` webhook handler (Next.js) and its corresponding Temporal background workflow (`PRReviewWorkflow` in Python) to fetch raw PR diffs, sanitize/truncate them, assemble RAG context with active guardrails, call LiteLLM proxy with structured output schema, and enforce runaway-cost cancellation on rapid pushes.

**Architecture:**

- Next.js Webhook Router receives `pull_request` (`opened`, `synchronize`), validates active repository, and triggers Temporal workflow.
- Python Temporal Workflow (`PRReviewWorkflow`) manages the lifecycle for a given PR, terminating/cancelling prior runs on rapid commit pushes.
- `fetch_pr_diff_activity` fetches raw diff from GitHub API using installation token, strips lockfiles/binaries/minified files, and truncates if exceeding 30,000 tokens.
- `generate_ai_review_activity` calls `build_system_prompt` (injecting active org/repo guardrails from PostgreSQL and relevant RAG embeddings from pgvector), invokes LiteLLM `/chat/completions` with JSON schema enforcement, and catches context length errors gracefully.

**Tech Stack:** Next.js App Router, TypeScript, Drizzle ORM, Python 3.12, Temporal SDK, Pydantic v2, LiteLLM Proxy, asyncpg, Bun Test, Pytest.

**Spec:** Task Brief Task 63 — Build Pull Request AI Review Workflow

> **Note:** This plan was written against an earlier working brief. In `task/Task.md`, Task 63 is "AI PR summary webhook integration"; the PR review pipeline spans Tasks 63-65 there (webhook integration, triage function, automation/publishers). Where this plan and `task/Task.md` diverge, treat `task/Task.md` as canonical — see `EPIC-6-AUDIT.md` for the full drift inventory.

## Global Constraints

- Never commit or log secrets, tokens, or unverified JWTs.
- Tenant isolation: All database queries must be strictly scoped by `org_id` and `repo_id`.
- Temporal workflow IDs must be deterministic: `pr-review-${repo_id}-${pr_number}`.
- Runaway cost prevention: `synchronize` events on the same PR cancel/terminate earlier in-flight runs.
- LiteLLM context length limits must be caught and gracefully return `approval_status: "COMMENT"`.

---

### Task 1: Next.js Pull Request Webhook Handler & Temporal Dispatch

**Files:**

- Create: `apps/web/src/lib/webhooks/pull_request.ts`
- Modify: `apps/web/src/lib/webhook-router.ts:34-36`
- Modify: `apps/web/src/lib/temporal.ts`
- Test: `apps/web/tests/webhook-pull-request.test.ts`

**Interfaces:**

- Consumes: `db` from `@/db`, `repos` from `@devorbyx/db`, `getTemporalClient` from `@/lib/temporal`
- Produces: `handlePullRequestEvent(payload: GitHubPullRequestPayload): Promise<PullRequestEventProcessingResult>`, `startPRReviewWorkflow(options: StartPRReviewOptions): Promise<WorkflowHandle>`

- [ ] **Step 1: Write the failing tests for pull request webhook handler and Temporal launcher**

Create `apps/web/tests/webhook-pull-request.test.ts` testing:

- Valid `opened` and `synchronize` events enqueuing workflow.
- Ignored actions (`closed`, `reopened`, `labeled`, etc.).
- Missing repo or inactive repo handling.
- Database error fail-closed handling.
- Workflow launcher passing `repo_id`, `org_id`, `pr_number`, `head_sha`.

- [ ] **Step 2: Run test to verify it fails**

Run: `export PATH=$PATH:/Users/aizen/.bun/bin:/opt/homebrew/bin && bun test apps/web/tests/webhook-pull-request.test.ts`
Expected: FAIL with module not found or missing exports.

- [ ] **Step 3: Implement `apps/web/src/lib/temporal.ts` PR workflow launcher and `apps/web/src/lib/webhooks/pull_request.ts`**

Add `PRReviewWorkflowInput`, `startPRReviewWorkflow` to `apps/web/src/lib/temporal.ts`, implement `handlePullRequestEvent` and `enqueuePRReviewJob` in `apps/web/src/lib/webhooks/pull_request.ts`, and wire into `apps/web/src/lib/webhook-router.ts`.

- [ ] **Step 4: Run test to verify it passes**

Run: `export PATH=$PATH:/Users/aizen/.bun/bin:/opt/homebrew/bin && bun test apps/web/tests/webhook-pull-request.test.ts`
Expected: PASS.

- [ ] **Step 5: Run all web tests**

Run: `export PATH=$PATH:/Users/aizen/.bun/bin:/opt/homebrew/bin && bun test apps/web/tests`
Expected: All tests PASS.

---

### Task 2: AI Review Schemas & Diff Sanitizer / Truncation Service

**Files:**

- Create: `apps/api/app/schemas/pr_review.py`
- Create: `apps/api/app/services/diff_sanitizer.py`
- Test: `apps/api/tests/test_diff_sanitizer.py`

**Interfaces:**

- Consumes: None
- Produces: `ApprovalStatus`, `GuardrailViolation`, `InlineComment`, `PRReviewResult`, `PRDiffResult`, `sanitize_and_truncate_diff(raw_diff: str, max_tokens: int = 30000) -> PRDiffResult`

- [ ] **Step 1: Write the failing tests for diff sanitizer & truncation**

Create `apps/api/tests/test_diff_sanitizer.py` testing:

- Stripping lockfiles (`package-lock.json`, `yarn.lock`, `pnpm-lock.yaml`, `uv.lock`, `Cargo.lock`, etc.).
- Stripping binary diffs and minified files.
- Truncating diffs exceeding 30,000 tokens (~120,000 chars) with truncation notice.
- Correct file changed list extraction and character counts.

- [ ] **Step 2: Run test to verify it fails**

Run: `uv run pytest apps/api/tests/test_diff_sanitizer.py`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `apps/api/app/schemas/pr_review.py` and `apps/api/app/services/diff_sanitizer.py`**

Define Pydantic v2 schemas and diff sanitizer utility.

- [ ] **Step 4: Run test to verify it passes**

Run: `uv run pytest apps/api/tests/test_diff_sanitizer.py`
Expected: PASS.

---

### Task 3: Context Assembler & Guardrail Injector Service

**Files:**

- Create: `apps/api/app/services/context_assembler.py`
- Test: `apps/api/tests/test_context_assembler.py`

**Interfaces:**

- Consumes: `get_db_pool` from `app.core.database`, `search_repository` & `embed_query` from `app.retrieval.search`
- Produces: `build_system_prompt(repo_id: str, org_id: str, pr_title: str, diff_text: str, pr_body: str = "", pool: asyncpg.Pool | None = None) -> tuple[str, list[dict[str, Any]]]`

- [ ] **Step 1: Write the failing tests for context assembler**

Create `apps/api/tests/test_context_assembler.py` testing:

- Active guardrails query for `org_id` and `repo_id`.
- Inactive guardrails exclusion.
- RAG semantic search query construction and formatting.
- System prompt output containing guardrails, code guidelines, and JSON schema instructions.

- [ ] **Step 2: Run test to verify it fails**

Run: `uv run pytest apps/api/tests/test_context_assembler.py`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `apps/api/app/services/context_assembler.py`**

Implement `build_system_prompt` and guardrail injection logic.

- [ ] **Step 4: Run test to verify it passes**

Run: `uv run pytest apps/api/tests/test_context_assembler.py`
Expected: PASS.

---

### Task 4: Temporal PR Review Activities & Worker Registration

**Files:**

- Create: `apps/api/app/activities/pr_review.py`
- Modify: `apps/api/app/activities/__init__.py`
- Modify: `apps/api/app/workers/ingestion_worker.py`
- Test: `apps/api/tests/test_pr_review_activities.py`

**Interfaces:**

- Consumes: `get_installation_access_token` from `app.services.github_auth`, `sanitize_and_truncate_diff`, `build_system_prompt`, `PRReviewResult`
- Produces: `fetch_pr_diff_activity`, `generate_ai_review_activity`

- [ ] **Step 1: Write the failing tests for PR review activities**

Create `apps/api/tests/test_pr_review_activities.py` testing:

- `fetch_pr_diff_activity` with mocked GitHub API returning diff and installation token.
- `generate_ai_review_activity` with mocked LiteLLM `/chat/completions` returning valid JSON conforming to `PRReviewResult`.
- Graceful handling of LiteLLM context length error (returning `approval_status: "COMMENT"` with "This PR is too large for automated AI review...").

- [ ] **Step 2: Run test to verify it fails**

Run: `uv run pytest apps/api/tests/test_pr_review_activities.py`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `apps/api/app/activities/pr_review.py` and register in worker**

Implement activities and register them in `apps/api/app/activities/__init__.py` and `apps/api/app/workers/ingestion_worker.py`.

- [ ] **Step 4: Run test to verify it passes**

Run: `uv run pytest apps/api/tests/test_pr_review_activities.py`
Expected: PASS.

---

### Task 5: Temporal PRReviewWorkflow & Rapid Push Cancellation

**Files:**

- Create: `apps/api/app/workflows/pr_review.py`
- Create: `apps/api/src/workflows/pr_review.py`
- Modify: `apps/api/app/workflows/__init__.py`
- Modify: `apps/api/src/workflows/__init__.py`
- Modify: `apps/api/app/workers/ingestion_worker.py`
- Test: `apps/api/tests/test_pr_review_workflow.py`

**Interfaces:**

- Consumes: `fetch_pr_diff_activity`, `generate_ai_review_activity`
- Produces: `PRReviewWorkflow`, `PRReviewWorkflowInput`, `start_pr_review_workflow`

- [ ] **Step 1: Write the failing tests for PRReviewWorkflow and The Workflow Cancellation Test**

Create `apps/api/tests/test_pr_review_workflow.py` testing:

- Successful end-to-end workflow execution with mock activities returning review results.
- **The Workflow Cancellation Test**: Starting a `PRReviewWorkflow` for PR #10, then immediately starting a second `PRReviewWorkflow` for PR #10 with a new commit SHA. Asserting the first run is cancelled/terminated and only the second one proceeds to the LLM activity.

- [ ] **Step 2: Run test to verify it fails**

Run: `uv run pytest apps/api/tests/test_pr_review_workflow.py`
Expected: FAIL with module not found.

- [ ] **Step 3: Implement `apps/api/app/workflows/pr_review.py`, re-export in `src/workflows/pr_review.py`, and register in worker**

Implement `PRReviewWorkflow` and `start_pr_review_workflow` with cancellation logic.

- [ ] **Step 4: Run test to verify it passes**

Run: `uv run pytest apps/api/tests/test_pr_review_workflow.py`
Expected: PASS.

---

### Task 6: Full Verification, Linting & Regression Suite

**Files:**

- Verify: all modified and created files across `apps/web` and `apps/api`

- [ ] **Step 1: Run Python test suite**

Run: `uv run pytest`
Expected: 100% PASS.

- [ ] **Step 2: Run Python linter**

Run: `uv run ruff check .`
Expected: Zero errors.

- [ ] **Step 3: Run TypeScript test suite**

Run: `export PATH=$PATH:/Users/aizen/.bun/bin:/opt/homebrew/bin && bun test apps/web/tests`
Expected: 100% PASS.

- [ ] **Step 4: Git commit with conventional commit message**

Commit: `feat(api): build pull request AI review workflow and webhook handler (Task 63)`
