import { NextResponse, type NextRequest } from "next/server";
import { and, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db, auditLogs, users } from "@/db";
import { withRole } from "@/lib/api-middlewares";

export const dynamic = "force-dynamic";

const querySchema = z.object({
  limit: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : 50))
    .pipe(z.number().min(1).max(100)),
  offset: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : 0))
    .pipe(z.number().min(0)),
  page: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : undefined))
    .pipe(z.number().min(1).optional()),
  action: z.string().trim().optional(),
  targetType: z.string().trim().optional(),
  target_type: z.string().trim().optional(),
});

/**
 * GET /api/orgs/[orgId]/audit-logs
 *
 * Protected with `withRole('maintainer')` (accessible to maintainers and organization owners).
 *
 * Immutability Guarantee:
 * Audit logs are strictly append-only records with no PUT, PATCH, or DELETE endpoints.
 *
 * Features:
 * - Scoped strictly to the requested organization for multi-tenant isolation.
 * - LEFT JOIN on users table to resolve actor profiles (email, username, avatar).
 * - Gracefully handles system-level actions (`actor_id = null`) with `actor: null`.
 * - Supports pagination via `limit` (default 50) and `offset` / `page`.
 * - Orders logs chronologically descending (`created_at DESC`).
 */
export const GET = withRole("maintainer", async (req: NextRequest, { orgId }) => {
  const { searchParams } = new URL(req.url);

  const rawParams = {
    limit: searchParams.get("limit") ?? undefined,
    offset: searchParams.get("offset") ?? undefined,
    page: searchParams.get("page") ?? undefined,
    action: searchParams.get("action") ?? undefined,
    targetType: searchParams.get("targetType") ?? undefined,
    target_type: searchParams.get("target_type") ?? undefined,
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

  const { limit, offset: rawOffset, page, action, targetType, target_type } = parseResult.data;
  const offset = page ? (page - 1) * limit : rawOffset;
  const filterTargetType = targetType || target_type;

  try {
    const conditions = [eq(auditLogs.orgId, orgId)];

    if (action && action.trim().length > 0) {
      conditions.push(eq(auditLogs.action, action.trim()));
    }

    if (filterTargetType && filterTargetType.trim().length > 0) {
      conditions.push(eq(auditLogs.targetType, filterTargetType.trim()));
    }

    const whereClause = and(...conditions);

    // 1. Fetch total count matching criteria for pagination
    const [countResult] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(auditLogs)
      .where(whereClause);

    const total = Number(countResult?.count ?? 0);

    // 2. Fetch paginated audit log records with resolved actor data
    const rows = await db
      .select({
        id: auditLogs.id,
        orgId: auditLogs.orgId,
        actorId: auditLogs.actorId,
        action: auditLogs.action,
        targetType: auditLogs.targetType,
        targetId: auditLogs.targetId,
        metadata: auditLogs.metadata,
        createdAt: auditLogs.createdAt,
        actor: {
          id: users.id,
          email: users.email,
          githubUsername: users.githubUsername,
          avatarUrl: users.avatarUrl,
        },
      })
      .from(auditLogs)
      .leftJoin(users, eq(auditLogs.actorId, users.id))
      .where(whereClause)
      .orderBy(desc(auditLogs.createdAt))
      .limit(limit)
      .offset(offset);

    // 3. Format response records
    const formatted = rows.map((r) => ({
      id: r.id,
      orgId: r.orgId,
      actorId: r.actorId,
      action: r.action,
      targetType: r.targetType,
      targetId: r.targetId,
      metadata: r.metadata ?? {},
      createdAt: r.createdAt,
      actor:
        r.actorId && r.actor?.id
          ? {
              id: r.actor.id,
              email: r.actor.email,
              name: r.actor.githubUsername,
              githubUsername: r.actor.githubUsername,
              avatarUrl: r.actor.avatarUrl,
            }
          : null,
    }));

    return NextResponse.json(
      {
        logs: formatted,
        data: formatted,
        pagination: {
          total,
          limit,
          offset,
          hasMore: offset + formatted.length < total,
        },
      },
      { status: 200 }
    );
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to retrieve organization audit logs",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
