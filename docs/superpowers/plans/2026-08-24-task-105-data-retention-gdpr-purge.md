# Task 105 Implementation Plan — Automated Data Retention & GDPR Purge Workflow

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Nightly Temporal cron workflow that prunes old telemetry, deletes expired PATs, and hard-deletes users/orgs past their 30-day soft-delete grace window; API endpoints soft-delete instead of hard-delete.

**Architecture:** Three Temporal activities (batched raw-SQL bulk deletes via asyncpg) orchestrated by one daily-cron Schedule workflow. Web API `DELETE /api/user` and `DELETE /api/orgs/[orgId]` set `deleted_at` only; org delete synchronously cancels the active Stripe subscription.

**Tech Stack:** Python 3.12 + temporalio ≥1.31 + asyncpg (`apps/api`); Drizzle ORM 0.45 (`packages/db`); Next.js App Router + bun:test (`apps/web`).

**Spec:** Task 105 brief (Epic 14 — Platform Administration & Scaling): retention workflow as daily cron; Activity 1 prune audit_logs/ai_actions/guardrail_logs >90d; Activity 2 delete expired PATs; Activity 3 hard-delete users/orgs with deleted_at >30 days via cascading FKs; soft-delete API updates; Stripe instant-cancel edge case; batched deletes with sleep loops.

## Global Constraints

- Follow existing monorepo layout: Python Temporal lives in `apps/api/app/` (workflows/, activities/, workers/), NOT `/apps/workers/temporal/`; schema is `packages/db/src/schema.ts`, NOT `/packages/database/`
- Batch deletes ≤5000 rows per statement, short sleep between batches, `activity.heartbeat()` per iteration
- Hard delete is permanent (GDPR right-to-be-forgotten); no cold storage offload, no restore UI
- Ruff: line-length 100, target py312, isort known-first-party `["app"]`
- Web routes use `withAuth` / `withRole("owner")` middleware and `logAuditAction`; tests are bun:test in `apps/web/tests/` mocking `auth.api.getSession`
- Python tests mirror `_mock_db` pool pattern from `apps/api/tests/test_run_workflow.py`; workflow tests use `temporalio.testing.WorkflowEnvironment.start_time_skipping()`

---

### Task 1: Schema — `deleted_at` columns + partial indexes

**Files:**

- Modify: `packages/db/src/schema.ts` (orgs table ~line 35-48, users table ~line 56-71)

**Interfaces:**

- Produces: nullable `deletedAt: Date | null` column on `users` and `orgs`; partial indexes `users_deleted_at_idx` and `orgs_deleted_at_idx` on `(deleted_at) WHERE deleted_at IS NOT NULL`. Later tasks query `deleted_at IS NOT NULL AND deleted_at < cutoff`.

- [ ] **Step 1:** Edit schema. Convert both tables to third-arg config form (like `orgMemberships`). Add after `updatedAt`:

```ts
deletedAt: timestamp("deleted_at", { withTimezone: true, mode: "date" }),
```

Third arg for users:

```ts
(t) => [
  index("users_deleted_at_idx")
    .on(t.deletedAt)
    .where(sql`deleted_at IS NOT NULL`),
];
```

Same pattern for orgs with index name `orgs_deleted_at_idx`.

- [ ] **Step 2:** Generate migration from repo root: `bun run db:generate` → creates numbered SQL in `packages/db/src/migrations/`.
- [ ] **Step 3:** Verify: `bun run db:check` passes; `turbo run typecheck --filter=@devorbyx/db` passes.
- [ ] **Step 4:** Commit: `feat(db): add soft-delete timestamps to users and orgs`

### Task 2: Retention activities (Python)

**Files:**

- Create: `apps/api/app/activities/retention_activities.py`
- Test: `apps/api/tests/test_retention_activities.py`

**Interfaces:**

- Consumes: `get_db_pool()` from `app.core.database`; `activity.defn`/`activity.heartbeat` from temporalio.
- Produces (Task 3 consumes):
  - `prune_old_logs_activity(payload: dict | None = None) -> dict` — keys `retention_days` (default 90), `batch_size` (default 5000); returns `{"status": "success", "deleted": {table_name: total_rows}, "cutoff": iso_string}`
  - `delete_expired_tokens_activity(payload: dict | None = None) -> dict` — returns `{"status": "success", "deleted": {"personal_access_tokens": n}}`
  - `hard_delete_expired_accounts_activity(payload: dict | None = None) -> dict` — keys `grace_days` (default 30), `batch_size` (default 200); returns `{"status": "success", "users_deleted": n, "orgs_deleted": m}`

Implementation requirements:

```python
TABLES_AND_COLUMNS: dict[str, str] = {
    "audit_logs": "created_at",
    "ai_actions": "created_at",
    "guardrail_logs": "created_at",
}  # allowlist — table/column names interpolated only from these constants

BATCH_SIZE = 5000
BATCH_SLEEP_SECONDS = 0.25

async def _batched_delete(pool, table: str, column: str, cutoff, batch_size: int) -> int:
    total = 0
    while True:
        async with pool.acquire() as conn:
            status = await conn.execute(
                f"DELETE FROM {table} WHERE {column} < $1 "
                f"AND id IN (SELECT id FROM {table} WHERE {column} < $1 LIMIT $2)",
                cutoff,
                batch_size,
            )
        deleted = int(status.split()[-1])
        total += deleted
        activity.heartbeat()
        if deleted == 0:
            return total
        await asyncio.sleep(BATCH_SLEEP_SECONDS)
```

`hard_delete_expired_accounts_activity`: compute `grace_cutoff = datetime.now(timezone.utc) - timedelta(days=grace_days)`; for each table in `("users", "orgs")`: `SELECT id FROM {t} WHERE deleted_at IS NOT NULL AND deleted_at < $1`, chunk ids by batch_size, `DELETE FROM {t} WHERE id = ANY($1::uuid[])`, heartbeat per chunk (FK `ON DELETE CASCADE` wipes children). Raise `ApplicationError` on DB failure (mirror notifications.py error style).

- [ ] Write failing tests first (grace period test: fake conn whose `fetch` returns only User A's id for 31-day-old user; assert `execute` deletes A only; token cleanup asserts SQL contains `personal_access_tokens` and `expires_at`; batching loop test: execute statuses `"DELETE 5000"` then `"DELETE 0"` → sleep called once, returns 5000).
- [ ] Run `uv run pytest tests/test_retention_activities.py -v` (in apps/api) → FAIL.
- [ ] Implement module.
- [ ] Re-run → PASS. Also `uv run ruff check app tests`.
- [ ] Commit: `feat(api): add batched data-retention Temporal activities`

### Task 3: DataRetentionWorkflow + daily cron schedule

**Files:**

- Create: `apps/api/app/workflows/retention_workflow.py`
- Modify: `apps/api/app/workers/ingestion_worker.py` (append workflow + activities to `ALL_INGESTION_WORKFLOWS` / `ALL_INGESTION_ACTIVITIES`)
- Test: `apps/api/tests/test_retention_workflow.py`

**Interfaces:**

- Consumes: three activities from Task 2 (signatures above).
- Produces: `DataRetentionWorkflow` (workflow name `"DataRetentionWorkflow"`) returning `{"status": "success", "logs": ..., "tokens": ..., "accounts": ...}`; `async def ensure_retention_schedule(client: Client, task_queue: str | None = None) -> None`; constants `SCHEDULE_ID = "data-retention-daily"`, `RETENTION_CRON = "0 3 * * *"`.

```python
@workflow.defn(name="DataRetentionWorkflow")
class DataRetentionWorkflow:
    @workflow.run
    async def run(self, input: dict[str, Any] | None = None) -> dict[str, Any]:
        logs = await workflow.execute_activity(
            prune_old_logs_activity,
            start_to_close_timeout=timedelta(minutes=30),
            retry_policy=_RETRY_POLICY,
        )
        tokens = await workflow.execute_activity(delete_expired_tokens_activity, ...)
        accounts = await workflow.execute_activity(hard_delete_expired_accounts_activity, ...)
        return {"status": "success", "logs": logs, "tokens": tokens, "accounts": accounts}

# RetryPolicy: initial 2s, backoff 2.0, max interval 30s, max attempts 3 (matches issue_triage)

async def ensure_retention_schedule(client, task_queue=None) -> None:
    # tq = task_queue or settings.TEMPORAL_TASK_QUEUE fallback
    # try existing handle.update(spec=cron spec); except → client.create_schedule(
    #     SCHEDULE_ID,
    #     Schedule(action=ScheduleActionStartWorkflow(DataRetentionWorkflow.run, [], task_queue=tq),
    #              spec=ScheduleSpec(cron_expressions=[RETENTION_CRON]),
    #              policy=SchedulePolicy(overlap=ScheduleOverlapPolicy.SKIP)))
```

Module-level `if __name__ == "__main__"` runner: `Client.connect(settings.TEMPORAL_ADDRESS)` → `ensure_retention_schedule(client)`.

Tests mirror `test_run_workflow.py`: `WorkflowEnvironment.start_time_skipping()` + Worker running real workflow with mocked activity implementations; assert all three activities execute sequentially and result aggregates counts. Unit-test `ensure_retention_schedule` with mocked client asserting `create_schedule` receives cron expression and SKIP overlap policy.

- [ ] Failing tests → implement → pass → `ruff check` clean.
- [ ] Commit: `feat(api): register DataRetentionWorkflow with nightly cron schedule`

### Task 4: Soft-delete endpoints

**Files:**

- Create: `apps/web/src/app/api/user/route.ts`
- Modify: `apps/web/src/app/api/orgs/[orgId]/route.ts` (add DELETE export)
- Test: create `apps/web/tests/user-deletion-api.test.ts`, `apps/web/tests/org-deletion-api.test.ts`

**Interfaces:**

- Consumes: `withAuth` from `@/lib/auth`; `withRole("owner")` from `@/lib/api-middlewares`; `logAuditAction` from `@/lib/audit-logger`; `getStripeClient` from `@/lib/stripe`; `db, users, sessions, orgs` from `@/db`; `deletedAt` column from Task 1.

`DELETE /api/user` (= `withAuth(async (_req, { user }) => ...)`):

1. `UPDATE users SET deleted_at = NOW(), updated_at = NOW() WHERE id = user.id AND deleted_at IS NULL RETURNING id` → empty ⇒ 404
2. Kill live sessions: `DELETE FROM sessions WHERE userId = user.id` (user row intact for admin restore within 30 days)
3. Audit log action `"user.account.deleted"`, targetType `"user"`, targetId `user.id`
4. Return `{ success: true, message: "Account scheduled for deletion; recoverable by an administrator within 30 days." }`

`DELETE /api/orgs/[orgId]` (= `withRole("owner", async (_req, { user, orgId }) => ...)`):

1. Select `stripeSubscriptionId, stripeCustomerId, deletedAt` from org → missing ⇒ 404; already deleted ⇒ 409
2. Stripe instant-cancel edge case: if `stripeSubscriptionId` → `await getStripeClient().subscriptions.cancel(stripeSubscriptionId)`. On Stripe failure return 502 `{ error: "Failed to cancel Stripe subscription..." }` WITHOUT soft-deleting (never silently keep billing; caller retries). The later `customer.subscription.deleted` webhook is idempotent.
3. `UPDATE orgs SET deleted_at = NOW(), plan = 'free', stripe_subscription_id = NULL, updated_at = NOW() WHERE id = orgId AND deleted_at IS NULL`
4. Audit log `"org.deleted"`; return `{ success: true, graceDays: 30 }`

Tests mirror `guardrails-api.test.ts` conventions (mock `authApi.getSession`, DB-availability skip, fixed UUIDs; mock `@/lib/stripe` via bun `mock.module` before importing route):

- user: DELETE sets `deletedAt`, removes sessions, second DELETE → 404
- org: owner OK + `subscriptions.cancel` awaited when subscription id present; cancel failure → 502 and `deletedAt` unchanged; non-owner → 403

- [ ] Failing tests → implement → `bun test apps/web/tests/user-deletion-api.test.ts apps/web/tests/org-deletion-api.test.ts` pass → eslint clean.
- [ ] Commit: `feat(web): soft-delete account and org endpoints with Stripe instant-cancel`

### Task 5: Full verification, review, push

- [ ] `uv run pytest tests/test_retention_activities.py tests/test_retention_workflow.py -v` (apps/api) + `uv run ruff check app tests`
- [ ] `bun test apps/web/tests/user-deletion-api.test.ts apps/web/tests/org-deletion-api.test.ts` (apps/web)
- [ ] `turbo run typecheck --filter=@devorbyx/db --filter=@devorbyx/web`
- [ ] Self-review full diff: scope creep, debug leftovers, style consistency
- [ ] Push current branch

## Epic 14 close-out followups (from Task 105 final review, 2026-08-24)

1. **MUST-FIX before Epic merge:** `audit_logs.org_id` is NOT NULL FK→orgs, so the `user.account.deleted` audit row can never persist for account self-deletion (`apps/web/src/app/api/user/route.ts`). Fix: nullable `org_id` or system-org migration.
2. **Policy decision:** user soft-delete/hard-delete never touches owned orgs — after grace purge, memberships cascade away leaving org alive, un-deleted, potentially billable. Decide: cascade soft-delete to sole-owner orgs OR ownership transfer.
3. Deferred minors (nice-to-have): hard-delete counts fetched ids vs DELETE statuses; no sleep between hard-delete chunks (200 rows); org DELETE `.returning()` race hardening; soft-deleted org still readable/writable via GET/PATCH during grace window.
