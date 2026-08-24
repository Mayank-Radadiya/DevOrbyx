import { NextResponse, type NextRequest } from "next/server";
import { and, eq, gte, sql } from "drizzle-orm";
import { z } from "zod";
import { readDb, repoMetrics, repos } from "@/db";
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
 * GET /api/orgs/[orgId]/metrics/top-repos
 *
 * Top Repositories API
 * Protected by withRole('maintainer') (accessible to organization owners and maintainers).
 *
 * Query Parameters:
 * - days: number (default 30, min 1, max 365)
 *
 * Logic:
 * - Dynamically aggregates repository metrics across the organization within the time window.
 * - Groups by individual repository.
 * - Computes total AI PR reviews, approved PRs, weighted approval rate, and guardrail violations.
 * - Returns two Top 5 leaderboard arrays:
 *   1. most_active: Top 5 repositories sorted by total_pr_reviews descending.
 *   2. most_violations: Top 5 repositories sorted by critical_violations descending.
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
        repoId: repos.id,
        fullName: repos.fullName,
        defaultBranch: repos.defaultBranch,
        isActive: repos.isActive,
        totalPrReviews: sql<number>`COALESCE(SUM(${repoMetrics.totalPrReviews}), 0)::int`,
        approvedPrs: sql<number>`COALESCE(SUM(${repoMetrics.approvedPrs}), 0)::int`,
        totalGuardrailViolations: sql<number>`COALESCE(SUM(${repoMetrics.totalGuardrailViolations}), 0)::int`,
        criticalViolations: sql<number>`COALESCE(SUM(${repoMetrics.criticalViolations}), 0)::int`,
      })
      .from(repos)
      .innerJoin(repoMetrics, eq(repos.id, repoMetrics.repoId))
      .where(and(eq(repos.orgId, orgId), gte(repoMetrics.date, startDate)))
      .groupBy(repos.id, repos.fullName, repos.defaultBranch, repos.isActive);

    const formattedRepos = rows.map((r) => {
      const totalPrs = Number(r.totalPrReviews || 0);
      const approved = Number(r.approvedPrs || 0);
      const violations = Number(r.totalGuardrailViolations || 0);
      const critical = Number(r.criticalViolations || 0);
      const approvalRate = totalPrs > 0 ? Number(((approved / totalPrs) * 100).toFixed(2)) : 0;

      const repoParts = r.fullName.split("/");
      const repoName = repoParts.length > 1 ? repoParts[1] : r.fullName;

      return {
        repoId: r.repoId,
        repoName,
        fullName: r.fullName,
        defaultBranch: r.defaultBranch,
        isActive: r.isActive,
        totalPrReviews: totalPrs,
        total_pr_reviews: totalPrs,
        approvedPrs: approved,
        approved_prs: approved,
        aiApprovalRate: approvalRate,
        ai_approval_rate: approvalRate,
        totalGuardrailViolations: violations,
        total_guardrail_violations: violations,
        criticalViolations: critical,
        critical_violations: critical,
      };
    });

    // 1. Most active: Top 5 sorted by total_pr_reviews descending
    const mostActive = [...formattedRepos]
      .sort((a, b) => b.totalPrReviews - a.totalPrReviews)
      .slice(0, 5);

    // 2. Most violations: Top 5 sorted by critical_violations descending (tie-break with total violations)
    const mostViolations = [...formattedRepos]
      .sort((a, b) => {
        if (b.criticalViolations !== a.criticalViolations) {
          return b.criticalViolations - a.criticalViolations;
        }
        return b.totalGuardrailViolations - a.totalGuardrailViolations;
      })
      .slice(0, 5);

    return NextResponse.json(
      {
        most_active: mostActive,
        mostActive,
        most_violations: mostViolations,
        mostViolations,
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to retrieve top repositories metrics",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
