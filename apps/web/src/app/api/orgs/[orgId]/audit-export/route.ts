import { type NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { MAX_AUDIT_EXPORT_DAYS, SYSTEM_ACTOR_EMAIL, getAuditLedger } from "@/db";
import { withRole } from "@/lib/api-middlewares";

export const dynamic = "force-dynamic";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const querySchema = z.object({
  from: z
    .string()
    .regex(DATE_RE, "from must be YYYY-MM-DD")
    .refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid from date")
    .optional(),
  to: z
    .string()
    .regex(DATE_RE, "to must be YYYY-MM-DD")
    .refine((v) => !Number.isNaN(new Date(v).getTime()), "Invalid to date")
    .optional(),
  format: z.enum(["csv", "json"]).optional().default("json"),
});

const CSV_HEADER = "run_id,authorizer,plan,changes,cost,outcome,created_at";

function escapeCsvField(value: string | null | undefined): string {
  if (value === null || value === undefined) return "";
  const s = String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * GET /api/orgs/[orgId]/audit-export?from=2026-08-01&to=2026-08-31&format=csv
 *
 * Owner-only export of the org's audit ledger: who authorized (approved_by ->
 * users.email), approved plan, changes (agent event summaries), cost, outcome.
 * Tenant-scoped via withRole orgId + repos.orgId join (runs.orgId nullable).
 * Date window defaults to the last 30 days, capped at 90; rows stream out of
 * the DB in 1000-row batches so massive exports can't OOM the function.
 * Runs with no approver export as system@devorbit.com.
 */
export const GET = withRole("owner", async (req: NextRequest, { orgId }) => {
  const { searchParams } = new URL(req.url);
  const parseResult = querySchema.safeParse({
    from: searchParams.get("from") ?? undefined,
    to: searchParams.get("to") ?? undefined,
    format: searchParams.get("format") ?? undefined,
  });
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Invalid query parameters",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const { from, to, format } = parseResult.data;
  const now = Date.now();
  const start = from ? new Date(from) : new Date(now - 30 * 24 * 60 * 60 * 1000);
  const end = to ? new Date(`${to}T23:59:59.999Z`) : new Date(now);
  if (start > end) {
    return NextResponse.json({ error: "Invalid date range: from is after to" }, { status: 400 });
  }
  if (end.getTime() - start.getTime() > MAX_AUDIT_EXPORT_DAYS * 24 * 60 * 60 * 1000) {
    return NextResponse.json(
      { error: `Date range exceeds ${MAX_AUDIT_EXPORT_DAYS} days` },
      { status: 400 }
    );
  }

  try {
    const ledger = await getAuditLedger(orgId, start, end);

    if (format === "json") {
      const payload = ledger.map((r) => ({
        run_id: r.runId,
        authorizer: r.authorizerEmail,
        plan: r.plan,
        changes: r.changes,
        cost: r.cost,
        outcome: r.outcome,
        created_at: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
      }));
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": 'attachment; filename="audit_export.json"',
        },
      });
    }

    const lines = [CSV_HEADER];
    for (const r of ledger) {
      lines.push(
        [
          escapeCsvField(r.runId),
          escapeCsvField(r.authorizerEmail ?? SYSTEM_ACTOR_EMAIL),
          escapeCsvField(r.plan ? JSON.stringify(r.plan) : ""),
          escapeCsvField(r.changes),
          escapeCsvField(String(r.cost)),
          escapeCsvField(r.outcome),
          escapeCsvField(
            r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt)
          ),
        ].join(",")
      );
    }

    return new Response(lines.join("\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": 'attachment; filename="audit_export.csv"',
      },
    });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to export audit ledger",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});
