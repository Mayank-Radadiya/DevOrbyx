# Task 81: AI Action History Schema & API — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Append-only `ai_actions` ledger recording every AI action (PR review, issue triage) published to GitHub, plus a paginated org-scoped list API.

**Architecture:** New pgEnum pair + `ai_actions` table in `packages/db/src/schema.ts` following the existing `prReviews`/`auditLogs` conventions. A shared never-throws `logAiAction()` helper in `apps/web/src/lib/ai-actions.ts` resolves the repo by `fullName`, inserts the ledger row, and swallows all DB errors so telemetry can never fail a Temporal activity. Both internal publisher routes call it after successful GitHub writes. A new `withRole('viewer')` GET route mirrors the audit-logs pagination/join pattern.

**Tech Stack:** Next.js App Router, Drizzle ORM + drizzle-kit migrations, Zod, bun:test.

**Spec:** Task 81 brief (Build AI Action History Schema & API). Out of scope: Activity Dashboard UI (Task 82), raw LLM JSON storage, retroactive GitHub scans.

## Global Constraints

- Ledger is append-only: NO PUT/PATCH/DELETE endpoints for ai-actions.
- DB logging failures must NOT fail the internal publisher APIs (Temporal worker must get 200).
- Log every invocation (no unique constraint on repo/type/number); UI must tolerate repeats.
- Indexes: `(org_id, created_at)` and `(repo_id, created_at)`.
- List API: `withRole('viewer')`, JOIN repos for name, `limit` (default 20)/`offset` pagination, optional `repoId` + `action_type` filters, `created_at DESC`.
- Status enums: action_type ∈ {pr_review, issue_triage}; status ∈ {approved, changes_requested, commented, triaged, spam}.
- Working tree contains unrelated WIP (notifications epic) — stage ONLY Task 81 files; schema.ts shared hunks handled via patch staging if feasible.
- This Next.js version may differ from training data (`apps/web/AGENTS.md`) — mirror existing route code exactly rather than inventing patterns.

---

### Task 1: Schema — ai_actions table

**Files:**

- Modify: `packages/db/src/schema.ts`

**Steps:**

- [ ] Add `aiActionTypeEnum = pgEnum("ai_action_type", ["pr_review", "issue_triage"])` and `aiActionStatusEnum = pgEnum("ai_action_status", ["approved", "changes_requested", "commented", "triaged", "spam"])`
- [ ] Add `aiActions` pgTable after `auditLogs`: id uuid pk default gen_random_uuid(); orgId uuid notNull refs orgs cascade; repoId uuid notNull refs repos cascade; actionType enum notNull; githubNumber integer notNull; githubUrl varchar(1024) notNull; summary text notNull; status enum notNull; createdAt timestamp defaultNow notNull. Indexes: `ai_actions_org_id_created_at_idx`, `ai_actions_repo_id_created_at_idx`. Export types via InferSelectModel/InferInsertModel.
- [ ] Add `aiActionsRelations` (org, repo) and wire into `reposRelations`/`orgsRelations` many-lists.
- [ ] Add zod schemas: `aiActionTypeZodSchema`, `aiActionStatusZodSchema`, `insertAiActionSchema`, `selectAiActionSchema` + Insert/Select types.
- [ ] Run: `bun run --filter=@devorbyx/db typecheck`

### Task 2: Migration

**Files:**

- Create: `packages/db/src/migrations/00XX_ai_actions.sql` (+ meta snapshot/journal via drizzle-kit)

**Steps:**

- [ ] `bun run --filter=@devorbyx/db db:generate` → verify new SQL creates enum types + table + indexes
- [ ] `bun run --filter=@devorbyx/db db:migrate` against local Postgres; if DB unreachable, report blocker but keep generated migration

### Task 3: Shared logging helper

**Files:**

- Create: `apps/web/src/lib/ai-actions.ts`

**Interfaces:**

- Produces: `logAiAction(input: LogAiActionInput): Promise<void>` — resolves `{orgId, repoId}` from `repos.fullName`; never throws. Also `mapApprovalStatusToActionStatus(status: string): AiActionStatus` (APPROVE→approved, REQUEST_CHANGES→changes_requested, else commented).
- Consumes: `db`, `repos`, `aiActions` from `@/db`.

```ts
export async function logAiAction(input: {
  repoFullName: string;
  actionType: "pr_review" | "issue_triage";
  githubNumber: number;
  githubUrl: string;
  summary: string;
  status: "approved" | "changes_requested" | "commented" | "triaged" | "spam";
}): Promise<void> {
  try {
    const [repo] = await db.select({ orgId: repos.orgId, id: repos.id }).from(repos).where(eq(repos.fullName, input.repoFullName)).limit(1);
    if (!repo) { console.warn(...); return; }
    await db.insert(aiActions).values({ orgId: repo.orgId, repoId: repo.id, ... });
  } catch (err) { console.warn("[AI Actions] non-blocking telemetry failure:", err); }
}
```

- [ ] Write helper; typecheck

### Task 4: Instrument PR review route

**Files:**

- Modify: `apps/web/src/app/api/internal/github/pulls/review/route.ts`
- Test: `apps/web/tests/internal-github-pulls-review.test.ts`

**Steps:**

- [ ] After successful createReview paths (before success return): call `logAiAction({repoFullName: repo_full_name, actionType:"pr_review", githubNumber: pr_number, githubUrl: https://github.com/${repo_full_name}/pull/${pr_number}, summary, status: mapApprovalStatusToActionStatus(approval_status)})`. Idempotent-skip path logs nothing (retry dedup).
- [ ] Update existing tests' mocks: stub `dbMock.select` (role lookup chain + repo lookup) and `dbMock.insert` in each octokit-mocked test so no real DB is touched.
- [ ] ADD Telemetry Isolation Test: octokit createReview succeeds; `spyOn(dbMock,"insert")` throws → expect HTTP 200 with success:true.

### Task 5: Instrument triage route

**Files:**

- Modify: `apps/web/src/app/api/internal/github/issues/triage/route.ts`
- Test: `apps/web/tests/internal-github-issues-triage.test.ts`

**Steps:**

- [ ] After successful createComment (non-idempotent path only): `logAiAction({...,actionType:"issue_triage", githubNumber: issue_number, githubUrl: .../issues/${issue_number}, summary: initial_response, status:"triaged"})`.
- [ ] Stub db mocks in existing octokit tests; add insert-throws-still-200 test.

### Task 6: List API

**Files:**

- Create: `apps/web/src/app/api/orgs/[orgId]/ai-actions/route.ts`

**Interfaces:**

- Produces: `GET /api/orgs/[orgId]/ai-actions?limit&offset&repoId&action_type` → `{ actions, data, pagination: { total, limit, offset, hasMore } }`; rows include `repoName` from innerJoin on repos.

**Steps:**

- [ ] Mirror audit-logs route: `withRole("viewer")`, zod query schema (limit default 20 max 100, offset ≥0, repoId uuid optional, action_type/actionType enum optional), count query + joined rows query, orderBy desc createdAt, append-only (no other methods).
- [ ] No PUT/PATCH/DELETE exported.

### Task 7: List API tests

**Files:**

- Test: `apps/web/tests/ai-actions-api.test.ts`

**Steps:**

- [ ] Following audit-logs-api.test.ts mocking style (authApi.getSession spyOn, MockDbChain casts): 401 unauthenticated; 200 happy path asserting join fields + pagination math; 400 invalid limit/action_type; filter conditions passed through (assert where args if pattern supports).

### Task 8: Verify & ship

- [ ] Full suite: `cd apps/web && bun test`; lint `bun run lint`; typecheck `bun run typecheck`; packages/db typecheck.
- [ ] Self-review diff for scope creep/debug leftovers.
- [ ] Stage ONLY Task 81 files (schema.ts hunk-split vs notifications WIP via git apply --cached if needed), commit `feat(ai-actions): add AI action history schema, publisher instrumentation, and list API`, push branch.
