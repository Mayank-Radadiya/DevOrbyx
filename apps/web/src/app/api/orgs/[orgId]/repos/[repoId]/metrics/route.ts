import { NextResponse, type NextRequest } from "next/server";
import { and, asc, eq, gte } from "drizzle-orm";
import { z } from "zod";
import { db, repoMetrics, repos } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";

export const dynamic = "force-dynamic";

const daysSchema = z.coerce.number().int().min(1).max(365).default(30);

/**
 * GET /api/orgs/[orgId]/repos/[repoId]/metrics?days=30
 *
 * Protected with `withRole('viewer')` (any org member).
 * Returns daily repo analytics rollups (PR reviews, AI approval rate,
 * guardrail violations) for the last `days` days in ascending date order.
 *
 * Strict Cross-Tenant Isolation:
 * Explicitly matches `id == repoId AND org_id == orgId` before reading metrics.
 *
 * Note: `aiApprovalRate` is a Drizzle numeric(5,2) and is returned as a
 * string per drizzle-orm convention; consumers should Number() it if needed.
 */
export const GET = withRole("viewer", async (req: NextRequest, { orgId, params }) => {
  const resolved = await Promise.resolve(params);
  // This route requires an explicit organization. Repository-based middleware
  // fallback is only appropriate for routes without an organization segment.
  const rawOrgId = resolved?.orgId;
  const targetOrgId = Array.isArray(rawOrgId) ? rawOrgId[0] : rawOrgId;
  if (targetOrgId !== orgId) {
    return NextResponse.json({ error: "Invalid organization ID format" }, { status: 400 });
  }

  const rawRepoId = resolved?.repoId;
  const targetRepoId = Array.isArray(rawRepoId) ? rawRepoId[0] : rawRepoId;

  if (!targetRepoId || !isValidUuid(targetRepoId)) {
    return NextResponse.json({ error: "Invalid repository ID format" }, { status: 400 });
  }

  const { searchParams } = new URL(req.url);
  const parsedDays = daysSchema.safeParse(searchParams.get("days") ?? undefined);
  if (!parsedDays.success) {
    return NextResponse.json({ error: "Invalid query parameters" }, { status: 400 });
  }
  const days = parsedDays.data;

  try {
    const [repo] = await db
      .select({ id: repos.id })
      .from(repos)
      .where(and(eq(repos.id, targetRepoId), eq(repos.orgId, orgId)))
      .limit(1);

    if (!repo) {
      return NextResponse.json(
        { error: "Repository not found in this organization" },
        { status: 404 }
      );
    }

    // Cutoff: today minus (days - 1), truncated to UTC day start so a
    // 7-day window covers 7 calendar days including today.
    const cutoff = new Date();
    cutoff.setUTCHours(0, 0, 0, 0);
    cutoff.setUTCDate(cutoff.getUTCDate() - (days - 1));

    // aiApprovalRate intentionally returned as string (drizzle numeric convention).
    const metrics = await db
      .select()
      .from(repoMetrics)
      .where(and(eq(repoMetrics.repoId, targetRepoId), gte(repoMetrics.date, cutoff)))
      .orderBy(asc(repoMetrics.date));

    return NextResponse.json({ metrics }, { status: 200 });
  } catch (error: unknown) {
    console.error(`[RepoMetrics] Error fetching metrics for repo ${targetRepoId}:`, error);
    return NextResponse.json({ error: "Failed to list repo metrics" }, { status: 500 });
  }
});
