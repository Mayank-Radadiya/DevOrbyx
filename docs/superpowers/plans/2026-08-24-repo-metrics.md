# Repository Metrics Schema & Aggregation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Track repo-level code quality and AI interaction metrics daily via `repo_metrics` table, a GET time-series API, and a Temporal cron workflow.

**Architecture:** Drizzle table with unique (repo_id, date) constraint; nightly Python Temporal workflow (3 activities: fetch active repos → calculate yesterday's aggregates from ai_actions/guardrail_logs → batch upsert); Next.js API route returns time-series for charts.

**Tech Stack:** Drizzle ORM (packages/db), asyncpg pool (apps/api Python Temporal worker), temporalio Schedule API cron "0 0 * * *" UTC, Next.js App Router route handlers, pytest + bun:test.

**Spec:** Task brief 102 (Epic 8 kickoff) — inline in session; acceptance criteria and edge cases reproduced in Global Constraints below.

## Global Constraints

- Schema lives in single file `packages/db/src/schema.ts` (pkg `@devorbyx/db`) — codebase convention, NOT `packages/database/schema/metrics.ts`
- Table: id uuid pk; repo_id uuid FK repos not null; date date not null; total_pr_reviews int default 0; ai_approval_rate numeric percentage; total_guardrail_violations int default 0; critical_violations int default 0; created_at timestamp default now
- UNIQUE index on (repo_id, date) — one row per repo per day
- API: GET /api/orgs/[orgId]/repos/[repoId]/metrics, `withRole("viewer")`, days query param default 30, ordered date ASC
- Workflow DailyMetricsWorkflow on cron schedule (midnight UTC): Activity1 fetch active repo ids; Activity2 calculate_repo_metrics_activity aggregates previous full UTC day from ai_actions + guardrail_logs using (repo_id, created_at) indexes; Activity3 batch UPSERT ON CONFLICT (repo_id, date) DO UPDATE — idempotent
- ai_approval_rate = approved_pr_reviews / total_pr_reviews * 100, rounded 2dp; total==0 → rate = 0.0 (no ZeroDivisionError)
- Zero-activity repos still get a row of zeros (no chart gaps)
- Nightly queries must not lock tables; use existing `ai_actions_repo_id_created_at_idx`; add matching composite index on guardrail_logs in same migration
- Out of scope: frontend UI/charts (Task 103), per-developer metrics, real-time streaming

---

### Task 1: repoMetrics schema + migration (+ guardrail composite index)

**Files:**

- Modify: `packages/db/src/schema.ts` (append after guardrailLogs)
- Create: `packages/db/src/migrations/00XX_*.sql` via drizzle-kit

**Step 1:** Add table:

```ts
export const repoMetrics = pgTable(
  "repo_metrics",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    date: date("date", { mode: "string" }).notNull(),
    totalPrReviews: integer("total_pr_reviews").notNull().default(0),
    aiApprovalRate: numeric("ai_approval_rate", { precision: 5, scale: 2 }).notNull().default("0"),
    totalGuardrailViolations: integer("total_guardrail_violations").notNull().default(0),
    criticalViolations: integer("critical_violations").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("repo_metrics_repo_id_date_uq").on(t.repoId, t.date)]
);
```

Export types `RepoMetric = InferSelectModel<typeof repoMetrics>`, `NewRepoMetric = InferInsertModel<typeof repoMetrics>`. Also declare `index("guardrail_logs_repo_id_created_at_idx").on(t.repoId, t.createdAt)` in the existing guardrailLogs table indexes array so migration includes it.

**Step 2:** `cd packages/db && bun run db:generate` then `bun run db:migrate`, `bun run db:check`.

**Step 3:** Add schema test following existing db package test style (assert unique constraint present on (repo_id, date)); run `bun run typecheck && bun test` in packages/db.

### Task 2: GET metrics API route

**Files:**

- Create: `apps/web/src/app/api/orgs/[orgId]/repos/[repoId]/metrics/route.ts`
- Test: `apps/web/tests/repo-metrics-api.test.ts`

Route (TDD — write failing tests first, following apps/web/tests/guardrail-logs-api.test.ts spy-chain pattern):

- `export const GET = withRole("viewer", ...)`; resolve `{ repoId }` from context param
- Tenancy check first: select from repos where `and(eq(repos.id, repoId), eq(repos.orgId, orgId))` → 404 JSON if no row
- zod query param `days`: coerce number, default 30, min 1, max 365; invalid → 400 JSON
- Cutoff = today − days as yyyy-mm-dd string; select repoMetrics where `and(eq(repoMetrics.repoId, repoId), gte(repoMetrics.date, cutoff))` orderBy asc(date)
- Return `NextResponse.json({ metrics })`; try/catch → 500 JSON; `export const dynamic = "force-dynamic"`

Tests: viewer OK returns metrics array ASC order; cross-org/missing repo → 404; invalid days → 400; absent days defaults to 30.

Run: `bun test` in apps/web; typecheck + lint.

### Task 3: Python activities — fetch ids, calculate metrics, batch upsert

**Files:**

- Create: `apps/api/app/activities/metrics_activities.py`
- Test: `apps/api/tests/test_metrics_activities.py`

Activities:

1. `fetch_active_repo_ids_activity() -> list[str]` — `SELECT id FROM repos WHERE is_active`
2. `calculate_repo_metrics_activity(repo_id: str) -> dict` — window `[date_trunc('day', now() - interval '1 day'), date_trunc('day', now()))`; aggregate SQL:

```sql
SELECT count(*) FILTER (WHERE action_type='pr_review'),
       count(*) FILTER (WHERE action_type='pr_review' AND status='approved')
FROM ai_actions WHERE repo_id=$1 AND created_at >= $2 AND created_at < $3
```

same shape for guardrail_logs (`count(*)`, `count(*) FILTER (WHERE severity='critical')`). Pure helper `_compute_row(date, pr_total, pr_approved, violations, critical)` does math — division-by-zero safe (`rate = round(approved / total * 100, 2) if total else 0.0`). 3. `upsert_repo_metrics_activity(rows: list[dict]) -> int` — executemany INSERT … `ON CONFLICT (repo_id, date) DO UPDATE SET` all metric cols.

Tests (mock get_db_pool, pattern test_notification_activity.py): spec's math aggregation test — 10 reviews (8 approved, 2 changes_requested), 5 violations (2 critical) → exactly `{total_pr_reviews: 10, ai_approval_rate: 80.0, total_guardrail_violations: 5, critical_violations: 2}`; zero denominator → rate 0.0; upsert SQL contains ON CONFLICT clause.

Run: `ruff check`, `pytest apps/api/tests/test_metrics_activities.py -q`.

### Task 4: DailyMetricsWorkflow + cron schedule + worker registration

**Files:**

- Create: `apps/api/app/workflows/metrics_workflow.py`
- Modify: `apps/api/app/workers/ingestion_worker.py`
- Test: `apps/api/tests/test_metrics_workflow.py`

Workflow: fetch ids → calculate per repo (sequential loop) → collect rows → upsert once → return `{"repos_aggregated": N}`. Activities started with start_to_close_timeout ~300s, retry defaults fine.

`ensure_daily_metrics_schedule(client)` — temporalio Schedule API: id `"daily-repo-metrics"`, action runs DailyMetricsWorkflow on ingestion task queue, spec cron `"0 0 * * *"` UTC; update if exists else create. Call from `run_ingestion_worker()` guarded try/except log-warning (never crash worker startup). Register workflow + all three activities in ALL_INGESTION_WORKFLOWS / ALL_INGESTION_ACTIVITIES.

Test: mock activity stubs → asserts call order fetch→calculate×N→upsert, rows passed through, zero-activity repos included.

Run: `ruff check`, `pytest apps/api/tests/test_metrics_workflow.py -q`, then whole `pytest apps/api/tests -q`.

### Task 5: Self-review + full suite + commit/push

- Full lint/typecheck/test: packages/db, apps/web, apps/api
- Diff review for debug leftovers/scope creep
- Conventional commit(s) per task already made during tasks; final push of branch `auto/task-102-127-epic-8-observability-live-feed-dashboard`
