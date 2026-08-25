# DORA Metrics Engine & Executive Dashboard Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Capture DORA metrics (Deployment Frequency, Lead Time for Changes) from GitHub webhooks and expose them via an Executive Dashboard.

**Architecture:** GitHub webhooks → `webhook-router.ts` dispatches `deployment_status` and merged-`pull_request` events to capture functions writing idempotent rows into new `deployments` / `lead_times` tables. Aggregation SQL centralized in `lib/dora.ts`, consumed by both the API route and the server page. UTC enforced everywhere (`AT TIME ZONE 'UTC'` in SQL).

**Tech Stack:** Next.js 16 App Router, Drizzle ORM (packages/db), Recharts 3, shadcn/ui, bun:test.

**Spec:** Epic 24 / Task 133 brief (DORA metrics engine; Change Failure Rate & MTTR explicitly out of scope, as is historical backfill).

## Global Constraints

- All date math/grouping in UTC (`AT TIME ZONE 'UTC')::date`, ISO strings parsed with `T00:00:00Z`)
- Every aggregation MUST filter `repos.orgId = :orgId` via innerJoin
- Writes → `db`, reads → `readDb`
- Lead time only when `merged === true`; unmerged closes ignored
- Idempotent ingestion: unique constraints + `.onConflictDoNothing()`
- Tests: `bun test` (spyOn mock style per `tests/webhook-pull-request.test.ts`)
- Next.js 16.3 breaking-change check before route code

### Codebase deviations from original brief

| Brief assumes                           | Actual repo                                                             | Adaptation                                   |
| --------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------- |
| `packages/database/schema/analytics.ts` | Single `packages/db/src/schema.ts`                                      | Append tables there                          |
| `app/api/webhooks/github/route.ts`      | `api/github/webhooks/route.ts` → `src/lib/webhook-router.ts` → handlers | Add handler files + router cases             |
| `dashboard/[orgSlug]/...`               | `[slug]` param everywhere                                               | `dashboard/[slug]/analytics/dora/page.tsx`   |
| shadcn DatePicker                       | Not installed                                                           | Native `<input type="date">` + preset Select |
| —                                       | `readDb` replica + `withRole("maintainer")` covers owner ≥ maintainer   | Reuse                                        |

---

### Task 1: Schema + migration

**Files:**

- Modify: `packages/db/src/schema.ts`

Tables:

```ts
export const deployments = pgTable(
  "deployments",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    environment: varchar("environment", { length: 32 }).notNull(),
    deployedAt: timestamp("deployed_at", { withTimezone: true, mode: "date" }).notNull(),
    commitSha: varchar("commit_sha", { length: 40 }).notNull(),
  },
  (t) => [
    unique("deployments_repo_env_sha_deployed_at_unique").on(
      t.repoId,
      t.environment,
      t.commitSha,
      t.deployedAt
    ),
    index("deployments_repo_id_idx").on(t.repoId),
    index("deployments_deployed_at_idx").on(t.deployedAt),
  ]
);

export const leadTimes = pgTable(
  "lead_times",
  {
    id: uuid("id")
      .primaryKey()
      .default(sql`gen_random_uuid()`),
    repoId: uuid("repo_id")
      .notNull()
      .references(() => repos.id, { onDelete: "cascade" }),
    prNumber: integer("pr_number").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(), // PR opened
    mergedAt: timestamp("merged_at", { withTimezone: true, mode: "date" }).notNull(),
    leadTimeMinutes: integer("lead_time_minutes").notNull(),
  },
  (t) => [
    unique("lead_times_repo_id_pr_number_unique").on(t.repoId, t.prNumber),
    index("lead_times_repo_id_idx").on(t.repoId),
    index("lead_times_merged_at_idx").on(t.mergedAt),
  ]
);
```

Plus zod/type exports at schema tail matching existing pattern.

Steps: append → `bun run --filter=@devorbyx/db db:generate` (expect `0056_*.sql`) → typecheck → attempt migrate → commit `feat(db): add deployments and lead_times tables for DORA metrics`.

### Task 2: Webhook ingestion

**Files:**

- Create: `apps/web/src/lib/webhooks/deployment_status.ts`
- Modify: `apps/web/src/lib/webhooks/pull_request.ts` (add `calculateLeadTimeMinutes`, `recordMergedPRLeadTime`)
- Modify: `apps/web/src/lib/webhook-router.ts` (+2 cases)
- Test: `apps/web/tests/dora-webhooks.test.ts`

Key behaviors:

- `calculateLeadTimeMinutes(createdAt, mergedAt)` = `Math.max(0, Math.floor((merged - created) / 60000))` — pure
- `recordMergedPRLeadTime`: guard `action === "closed" && merged === true` first; require both timestamps; repo lookup by `eq(repos.githubRepoId, String(repository.id))` + isActive; insert with onConflictDoNothing on `(repo_id, pr_number)`
- `handleDeploymentStatusEvent`: only `state === "success"` AND environment `=== "production"`; `deployedAt = deployment_status.created_at ?? updated_at ?? now`; insert with onConflictDoNothing
- Router: `case "deployment_status"` new; pull_request case additionally awaits lead-time capture

Tests include The Lead Time Math Test: `2026-08-20T10:00:00Z`→`11:30:00Z` === exactly 90; unmerged-closed ignored; non-production/non-success ignored; duplicate delivery safe.

Commit `feat(webhooks): capture DORA deployments and PR lead times`.

### Task 3: Aggregation lib + API

**Files:**

- Create: `apps/web/src/lib/dora.ts` — `getDoraMetrics(orgId, startDate, endDate)`
- Create: `apps/web/src/app/api/orgs/[orgId]/analytics/dora/route.ts` — thin `withRole("maintainer")` wrapper, zod `^\d{4}-\d{2}-\d{2}$` params

Aggregations (UTC day of `deployed_at` / `merged_at`, innerJoin repos on orgId):

- Deployments/day `COUNT(*)`
- Median/day `PERCENTILE_CONT(0.5) WITHIN GROUP (ORDER BY lead_time_minutes)`
- Overall median, no groupBy
- Merge series in JS → `{ timeSeries: [{date, deployments, medianLeadTimeMinutes}], summary: { totalDeployments, avgDailyDeployments, medianLeadTimeMinutes } }`

Commit `feat(api): DORA analytics endpoint with UTC aggregations`.

### Task 4: Executive dashboard UI

**Files:**

- Create: `apps/web/src/app/dashboard/[slug]/analytics/dora/page.tsx` (server, clones analytics/page.tsx auth flow)
- Create: `apps/web/src/components/analytics/dora-dashboard-view.tsx` (client: KPI Cards, preset Select 7/30/90 + native date inputs, refetch)
- Create: `apps/web/src/components/analytics/dora-charts.tsx` (LineChart deployments, BarChart median lead time; mirrors approval-rate-chart.tsx styling)
- Nav entry beside existing analytics link

Initial data server-side via `getDoraMetrics(orgId, -30d, today)`.

Commit `feat(dashboard): DORA executive dashboard with date-range filtering`.

### Task 5: Verify + ship

Full `bun test`, lint, typecheck; self-review diff; push current branch.
