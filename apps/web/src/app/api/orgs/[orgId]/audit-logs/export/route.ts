import { type NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { and, desc, eq, gte } from "drizzle-orm";
import { z } from "zod";
import { db, auditLogs, users } from "@/db";
import { withRole } from "@/lib/api-middlewares";

export const dynamic = "force-dynamic";

/** Hard cap per export window — bounds memory even for large orgs. */
export const MAX_EXPORT_DAYS = 90;
/** Rows per DB round-trip — never hold more than one batch plus output. */
export const EXPORT_BATCH_SIZE = 1000;
/** Fallback actor email for system actions (actor_id IS NULL). */
export const SYSTEM_ACTOR_EMAIL = "system@devorbit.com";

const querySchema = z.object({
  days: z
    .string()
    .optional()
    .transform((val) => (val ? parseInt(val, 10) : 30))
    .pipe(z.number().int().min(1).max(MAX_EXPORT_DAYS)),
});

const CSV_HEADER = "id,created_at,action,actor_id,actor_email,target_type,target_id,metadata";

function escapeCsvField(value: string | null | undefined): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * GET /api/orgs/[orgId]/audit-logs/export?days=30
 *
 * Owner-only CSV export of the org's immutable audit ledger.
 * Tenant-scoped via withRole orgId. Date window capped at 90 days and
 * rows fetched in 1000-row batches so a large ledger can't OOM the function.
 * System actions (actor_id NULL) export as system@devorbit.com.
 */
export const GET = withRole("owner", async (req: NextRequest, { orgId }) => {
  const { searchParams } = new URL(req.url);
  const parseResult = querySchema.safeParse({ days: searchParams.get("days") ?? undefined });
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Invalid query parameters",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const cutoff = new Date(Date.now() - parseResult.data.days * 24 * 60 * 60 * 1000);
  const whereClause = and(eq(auditLogs.orgId, orgId), gte(auditLogs.createdAt, cutoff));

  try {
    const lines = [CSV_HEADER];
    let offset = 0;

    for (;;) {
      const rows = await db
        .select({
          id: auditLogs.id,
          action: auditLogs.action,
          actorId: auditLogs.actorId,
          targetType: auditLogs.targetType,
          targetId: auditLogs.targetId,
          metadata: auditLogs.metadata,
          createdAt: auditLogs.createdAt,
          actorEmail: users.email,
        })
        .from(auditLogs)
        .leftJoin(users, eq(auditLogs.actorId, users.id))
        .where(whereClause)
        .orderBy(desc(auditLogs.createdAt))
        .limit(EXPORT_BATCH_SIZE)
        .offset(offset);

      if (rows.length === 0) break;

      for (const r of rows) {
        lines.push(
          [
            escapeCsvField(r.id),
            escapeCsvField(
              r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt)
            ),
            escapeCsvField(r.action),
            escapeCsvField(r.actorId),
            escapeCsvField(r.actorEmail ?? SYSTEM_ACTOR_EMAIL),
            escapeCsvField(r.targetType),
            escapeCsvField(r.targetId),
            escapeCsvField(r.metadata ? JSON.stringify(r.metadata) : ""),
          ].join(",")
        );
      }

      offset += rows.length;
      if (rows.length < EXPORT_BATCH_SIZE) break;
    }

    return new Response(lines.join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="audit_logs.csv"',
      },
    });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to export organization audit logs",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
