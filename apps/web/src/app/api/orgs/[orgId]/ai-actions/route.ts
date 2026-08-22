import { NextResponse, type NextRequest } from "next/server";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { aiActionTypeEnum, aiActions, db, repos } from "@/db";
import { withRole } from "@/lib/api-middlewares";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  limit: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : 20))
    .pipe(z.number().min(1).max(100)),
  offset: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : 0))
    .pipe(z.number().min(0)),
  repoId: z.string().uuid().optional(),
  repo_id: z.string().uuid().optional(),
  actionType: z.enum(aiActionTypeEnum.enumValues).optional(),
  action_type: z.enum(aiActionTypeEnum.enumValues).optional(),
});

/**
 * GET /api/orgs/[orgId]/ai-actions
 *
 * Protected with `withRole('viewer')` (accessible to all organization members).
 *
 * Immutability Guarantee:
 * The AI actions ledger is strictly append-only history with no PUT, PATCH,
 * or DELETE endpoints. New entries are only written by the internal publisher
 * APIs when the AI Project Brain acts on GitHub.
 *
 * Features:
 * - Scoped strictly to the requested organization for multi-tenant isolation.
 * - INNER JOIN on repos table to resolve the repository name alongside each action.
 * - Supports pagination via `limit` (default 20) and `offset`.
 * - Optional filters: `repoId` and `actionType` (`pr_review` | `issue_triage`).
 * - Orders actions chronologically descending (`created_at DESC`).
 */
export const GET = withRole("viewer", async (req: NextRequest, { orgId }) => {
  const { searchParams } = new URL(req.url);

  const rawParams = {
    limit: searchParams.get("limit") ?? undefined,
    offset: searchParams.get("offset") ?? undefined,
    repoId: searchParams.get("repoId") ?? undefined,
    repo_id: searchParams.get("repo_id") ?? undefined,
    actionType: searchParams.get("actionType") ?? undefined,
    action_type: searchParams.get("action_type") ?? undefined,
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

  const { limit, offset, repoId, repo_id, actionType, action_type } = parseResult.data;
  const filterRepoId = repoId || repo_id;
  const filterActionType = actionType || action_type;

  try {
    const conditions = [eq(aiActions.orgId, orgId)];

    if (filterRepoId) {
      conditions.push(eq(aiActions.repoId, filterRepoId));
    }

    if (filterActionType) {
      conditions.push(eq(aiActions.actionType, filterActionType));
    }

    const whereClause = and(...conditions);

    // 1. Fetch total count matching criteria for pagination
    const [countResult] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(aiActions)
      .where(whereClause);

    const total = Number(countResult?.count ?? 0);

    // 2. Fetch paginated AI actions with resolved repository names
    const rows = await db
      .select({
        id: aiActions.id,
        orgId: aiActions.orgId,
        repoId: aiActions.repoId,
        actionType: aiActions.actionType,
        githubNumber: aiActions.githubNumber,
        githubUrl: aiActions.githubUrl,
        summary: aiActions.summary,
        status: aiActions.status,
        createdAt: aiActions.createdAt,
        repoName: repos.fullName,
      })
      .from(aiActions)
      .innerJoin(repos, eq(aiActions.repoId, repos.id))
      .where(whereClause)
      .orderBy(desc(aiActions.createdAt))
      .limit(limit)
      .offset(offset);

    return NextResponse.json(
      {
        actions: rows,
        data: rows,
        pagination: {
          total,
          limit,
          offset,
          hasMore: offset + rows.length < total,
        },
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to retrieve organization AI actions",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
