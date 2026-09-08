import { and, desc, eq, gte, inArray, sql } from "drizzle-orm";
import { agentEventLogs, orgs, readDb, repos, runs } from "@/db";
import { budgetForPlan } from "./litellm-admin";
import { isValidUuid } from "./rbac";

/**
 * Conservative developer-time heuristic per completed run, throughput KPI only.
 * Per-PR savings use persisted roi_metrics rows (lib/roi/queries.ts), not this.
 * UI must label figures derived from this constant as heuristic/estimate.
 */
export const HOURS_SAVED_PER_RUN = 2.5;

/** Run statuses surfaced as failures/pauses on the ROI dashboard. */
export const ROI_FAILURE_STATUSES = ["test_failed", "paused_budget_exceeded"] as const;

export function calculateHoursSaved(completedRuns: number): number {
  if (!Number.isFinite(completedRuns) || completedRuns <= 0) return 0;
  return Math.round(completedRuns * HOURS_SAVED_PER_RUN * 100) / 100;
}

export interface RoiStatusBreakdown {
  total: number;
  completed: number;
  testFailed: number;
  budgetPaused: number;
}

export interface RoiTrendPoint {
  date: string;
  completed: number;
  failed: number;
}

export interface RoiFailureItem {
  id: string;
  repoId: string;
  repoName: string;
  status: string;
  createdAt: string;
}

export interface RoiBudget {
  spent: number;
  cap: number;
  remaining: number;
  percentUsed: number;
}

export interface OrgRoiResult {
  orgId: string;
  days: number;
  breakdown: RoiStatusBreakdown;
  hoursSaved: number;
  budget: RoiBudget;
  trend: RoiTrendPoint[];
  recentFailures: RoiFailureItem[];
  isEmpty: boolean;
}

export interface GetOrgRoiParams {
  orgId: string;
  days?: number;
}

const EMPTY_BREAKDOWN: RoiStatusBreakdown = {
  total: 0,
  completed: 0,
  testFailed: 0,
  budgetPaused: 0,
};

function emptyResult(orgId: string, days: number): OrgRoiResult {
  return {
    orgId,
    days,
    breakdown: { ...EMPTY_BREAKDOWN },
    hoursSaved: 0,
    budget: { spent: 0, cap: 0, remaining: 0, percentUsed: 0 },
    trend: [],
    recentFailures: [],
    isEmpty: true,
  };
}

/** Backfills every UTC day in [start, now] so charts render gaps as zeros. */
export function backfillTrend(
  rows: RoiTrendPoint[],
  startDate: Date,
  days: number
): RoiTrendPoint[] {
  const byDate = new Map(rows.map((r) => [r.date, r]));
  const out: RoiTrendPoint[] = [];
  const cursor = new Date(
    Date.UTC(startDate.getUTCFullYear(), startDate.getUTCMonth(), startDate.getUTCDate())
  );
  for (let i = 0; i < days; i++) {
    const key = cursor.toISOString().slice(0, 10);
    out.push(byDate.get(key) ?? { date: key, completed: 0, failed: 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return out;
}

/**
 * Aggregated ROI analytics for one organization over a trailing window.
 *
 * Tenant safety: `runs` carries no org_id, so every runs query joins
 * `repos` and filters `repos.orgId`. `agent_event_logs` filters its own
 * `orgId` column directly. All counting/summing happens in SQL.
 */
export async function getOrgRoiAnalytics({
  orgId,
  days = 30,
}: GetOrgRoiParams): Promise<OrgRoiResult> {
  if (!isValidUuid(orgId)) return emptyResult(orgId, days);
  const windowDays = Number.isFinite(days) && days > 0 ? Math.min(Math.floor(days), 365) : 30;

  const startDate = new Date();
  startDate.setUTCDate(startDate.getUTCDate() - windowDays);
  startDate.setUTCHours(0, 0, 0, 0);

  const [org] = await readDb
    .select({ id: orgs.id, plan: orgs.plan })
    .from(orgs)
    .where(eq(orgs.id, orgId))
    .limit(1);
  if (!org) return emptyResult(orgId, windowDays);

  const orgScope = eq(repos.orgId, orgId);
  const runWindow = and(orgScope, gte(runs.createdAt, startDate));

  const [statusRows, trendRows, spendRows, failureRows] = await Promise.all([
    // 1. Status breakdown — one GROUP BY, tenant-scoped via repos join.
    readDb
      .select({
        status: runs.status,
        count: sql<number>`COUNT(*)::int`,
      })
      .from(runs)
      .innerJoin(repos, eq(runs.repoId, repos.id))
      .where(runWindow)
      .groupBy(runs.status),
    // 2. Daily trend, buckets normalized to UTC days for chart alignment.
    readDb
      .select({
        day: sql<string>`to_char(date_trunc('day', ${runs.createdAt} AT TIME ZONE 'UTC'), 'YYYY-MM-DD')`,
        completed: sql<number>`COUNT(*) FILTER (WHERE ${runs.status} = 'completed')::int`,
        failed: sql<number>`COUNT(*) FILTER (WHERE ${runs.status} IN ('test_failed', 'paused_budget_exceeded'))::int`,
      })
      .from(runs)
      .innerJoin(repos, eq(runs.repoId, repos.id))
      .where(runWindow)
      .groupBy(sql`date_trunc('day', ${runs.createdAt} AT TIME ZONE 'UTC')`)
      .orderBy(sql`date_trunc('day', ${runs.createdAt} AT TIME ZONE 'UTC')`),
    // 3. Token/cost burn-down against the tier budget cap.
    readDb
      .select({
        total: sql<string>`COALESCE(SUM(${agentEventLogs.costDelta}), 0)`,
      })
      .from(agentEventLogs)
      .where(and(eq(agentEventLogs.orgId, orgId), gte(agentEventLogs.timestamp, startDate))),
    // 4. Most recent failed / budget-paused runs for investigation.
    readDb
      .select({
        id: runs.id,
        repoId: runs.repoId,
        repoName: repos.fullName,
        status: runs.status,
        createdAt: runs.createdAt,
      })
      .from(runs)
      .innerJoin(repos, eq(runs.repoId, repos.id))
      .where(and(orgScope, inArray(runs.status, [...ROI_FAILURE_STATUSES])))
      .orderBy(desc(runs.createdAt))
      .limit(10),
  ]);

  const breakdown: RoiStatusBreakdown = { ...EMPTY_BREAKDOWN };
  for (const row of statusRows) {
    const n = Number(row.count) || 0;
    breakdown.total += n;
    if (row.status === "completed") breakdown.completed += n;
    else if (row.status === "test_failed") breakdown.testFailed += n;
    else if (row.status === "paused_budget_exceeded") breakdown.budgetPaused += n;
  }

  // Buckets are the trailing `windowDays` UTC days ending today, so runs
  // created "today" land inside the chart range.
  const trendStart = new Date(startDate);
  trendStart.setUTCDate(trendStart.getUTCDate() + 1);
  const trend = backfillTrend(
    trendRows.map((r) => ({
      date: r.day,
      completed: Number(r.completed) || 0,
      failed: Number(r.failed) || 0,
    })),
    trendStart,
    windowDays
  );

  const spent = Number(spendRows[0]?.total ?? 0) || 0;
  const cap = budgetForPlan(org.plan);
  const percentUsed = cap > 0 ? Math.min((spent / cap) * 100, 100) : 0;

  return {
    orgId,
    days: windowDays,
    breakdown,
    hoursSaved: calculateHoursSaved(breakdown.completed),
    budget: {
      spent,
      cap,
      remaining: Math.max(cap - spent, 0),
      percentUsed: Math.round(percentUsed * 100) / 100,
    },
    trend,
    recentFailures: failureRows.map((r) => ({
      id: r.id,
      repoId: r.repoId,
      repoName: r.repoName ?? "Unknown",
      status: r.status,
      createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
    })),
    isEmpty: breakdown.total === 0,
  };
}
