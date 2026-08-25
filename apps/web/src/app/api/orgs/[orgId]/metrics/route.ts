import { NextResponse, type NextRequest } from "next/server";
import { and, asc, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { readDb, repoMetrics, repos, runs } from "@/db";
import { withRole } from "@/lib/api-middlewares";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  days: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : 30))
    .pipe(z.number().int().min(1).max(365)),
});

/**
 * GET /api/orgs/[orgId]/metrics
 *
 * Org-Wide Rollup API
 * Protected by withRole('maintainer') (accessible to organization owners and maintainers).
 *
 * Query Parameters:
 * - days: number (default 30, min 1, max 365)
 *
 * Logic:
 * - Dynamically queries the repo_metrics table joined with repos filtered by org_id.
 * - Groups results by date across all repositories in the organization.
 * - Aggregates total_pr_reviews, approved_prs, total_guardrail_violations, and critical_violations.
 * - Computes a mathematically correct weighted average for ai_approval_rate:
 *   ai_approval_rate = (SUM(approved_prs) / SUM(total_pr_reviews)) * 100
 * - Returns a single time-series array representing the entire organization alongside executive KPIs.
 */
export const GET = withRole("maintainer", async (req: NextRequest, { orgId }) => {
  const { searchParams } = new URL(req.url);

  const rawParams = {
    days: searchParams.get("days") ?? undefined,
  };

  const parseResult = querySchema.safeParse(rawParams);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Invalid query parameters",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { days } = parseResult.data;

  // Calculate cutoff start date in UTC
  const startDate = new Date();
  startDate.setDate(startDate.getDate() - days);
  startDate.setUTCHours(0, 0, 0, 0);

  try {
    const rows = await readDb
      .select({
        date: repoMetrics.date,
        totalPrReviews: sql<number>`COALESCE(SUM(${repoMetrics.totalPrReviews}), 0)::int`,
        approvedPrs: sql<number>`COALESCE(SUM(${repoMetrics.approvedPrs}), 0)::int`,
        totalGuardrailViolations: sql<number>`COALESCE(SUM(${repoMetrics.totalGuardrailViolations}), 0)::int`,
        criticalViolations: sql<number>`COALESCE(SUM(${repoMetrics.criticalViolations}), 0)::int`,
      })
      .from(repoMetrics)
      .innerJoin(repos, eq(repoMetrics.repoId, repos.id))
      .where(and(eq(repos.orgId, orgId), gte(repoMetrics.date, startDate)))
      .groupBy(repoMetrics.date)
      .orderBy(asc(repoMetrics.date));

    let sumTotalPrReviews = 0;
    let sumApprovedPrs = 0;
    let sumTotalGuardrailViolations = 0;
    let sumCriticalViolations = 0;

    const timeSeries = rows.map((r) => {
      const totalPrs = Number(r.totalPrReviews || 0);
      const approved = Number(r.approvedPrs || 0);
      const violations = Number(r.totalGuardrailViolations || 0);
      const critical = Number(r.criticalViolations || 0);

      sumTotalPrReviews += totalPrs;
      sumApprovedPrs += approved;
      sumTotalGuardrailViolations += violations;
      sumCriticalViolations += critical;

      // Weighted daily average: (SUM(approved_prs) / SUM(total_pr_reviews)) * 100
      const aiApprovalRate = totalPrs > 0 ? Number(((approved / totalPrs) * 100).toFixed(2)) : 0;

      const dateStr =
        r.date instanceof Date ? r.date.toISOString().split("T")[0] : String(r.date).split("T")[0];

      return {
        date: dateStr,
        total_pr_reviews: totalPrs,
        totalPrReviews: totalPrs,
        approved_prs: approved,
        approvedPrs: approved,
        ai_approval_rate: aiApprovalRate,
        aiApprovalRate: aiApprovalRate,
        total_guardrail_violations: violations,
        totalGuardrailViolations: violations,
        critical_violations: critical,
        criticalViolations: critical,
      };
    });

    const overallAiApprovalRate =
      sumTotalPrReviews > 0 ? Number(((sumApprovedPrs / sumTotalPrReviews) * 100).toFixed(2)) : 0;

    // Task 119 spec'd org stats: lifetime runs, PRs opened via runs, spend this month.
    const monthStart = new Date();
    monthStart.setUTCDate(1);
    monthStart.setUTCHours(0, 0, 0, 0);
    const [runStats] = await readDb
      .select({
        totalRuns: sql<number>`COUNT(*)::int`,
        prsOpened: sql<number>`COUNT(${runs.prUrl})::int`,
        spendThisMonth: sql<string>`COALESCE(SUM(CASE WHEN ${runs.createdAt} >= ${monthStart.toISOString()} THEN ${runs.totalCost} ELSE 0 END), 0)::text`,
      })
      .from(runs)
      .innerJoin(repos, eq(runs.repoId, repos.id))
      .where(eq(repos.orgId, orgId));

    return NextResponse.json(
      {
        metrics: timeSeries,
        timeSeries,
        summary: {
          days,
          totalPrReviews: sumTotalPrReviews,
          total_pr_reviews: sumTotalPrReviews,
          approvedPrs: sumApprovedPrs,
          approved_prs: sumApprovedPrs,
          overallAiApprovalRate,
          overall_ai_approval_rate: overallAiApprovalRate,
          totalGuardrailViolations: sumTotalGuardrailViolations,
          total_guardrail_violations: sumTotalGuardrailViolations,
          criticalViolations: sumCriticalViolations,
          critical_violations: sumCriticalViolations,
          totalRuns: Number(runStats?.totalRuns ?? 0),
          prsOpened: Number(runStats?.prsOpened ?? 0),
          spendThisMonth: Number(runStats?.spendThisMonth ?? 0),
        },
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to retrieve organization metrics rollup",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
