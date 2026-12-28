import { NextResponse, type NextRequest } from "next/server";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import { db, guardrailLogs, orgs } from "@/db";
import { withApiKey } from "@/lib/api-auth";
import { guardrailLogsQuerySchema } from "@/lib/validations/guardrail";

export const dynamic = "force-dynamic";

/**
 * GET /api/v1/orgs/[orgId]/guardrails/violations?severity=critical&limit=20&offset=0
 *
 * Public REST API: fetches active guardrail violations for the organization,
 * filterable by severity. Secured exclusively by an Organization API Key
 * with the `read:guardrails` scope.
 */
export const GET = withApiKey("read:guardrails", async (req: NextRequest, { orgId }) => {
  const searchParams = new URL(req.url).searchParams;
  const rawParams: Record<string, string> = {};
  for (const [key, value] of searchParams.entries()) {
    rawParams[key] = value;
  }

  const parsed = guardrailLogsQuerySchema.safeParse(rawParams);

  try {
    return await db.transaction(async (tx) => {
      // Keep the organization active for both export queries.
      const [org] = await tx
        .select({ id: orgs.id })
        .from(orgs)
        .where(and(eq(orgs.id, orgId), isNull(orgs.deletedAt)))
        .for("share");
      if (!org) return NextResponse.json({ error: "Not found" }, { status: 404 });

      if (!parsed.success) {
        return NextResponse.json(
          {
            error: "Invalid query parameters",
            details: parsed.error.flatten().fieldErrors,
          },
          { status: 400 }
        );
      }

      const { limit, offset, severity } = parsed.data;
      const conditions = [eq(guardrailLogs.orgId, orgId)];
      if (severity) {
        conditions.push(eq(guardrailLogs.severity, severity));
      }
      const whereClause = and(...conditions);

      const [{ total }] = await tx
        .select({ total: count() })
        .from(guardrailLogs)
        .where(whereClause);

      const violations = await tx
        .select({
          id: guardrailLogs.id,
          repoId: guardrailLogs.repoId,
          guardrailId: guardrailLogs.guardrailId,
          pullRequestNumber: guardrailLogs.pullRequestNumber,
          filePath: guardrailLogs.filePath,
          severity: guardrailLogs.severity,
          message: guardrailLogs.message,
          createdAt: guardrailLogs.createdAt,
        })
        .from(guardrailLogs)
        .where(whereClause)
        .orderBy(desc(guardrailLogs.createdAt))
        .limit(limit)
        .offset(offset);

      return NextResponse.json({ data: violations, total }, { status: 200 });
    });
  } catch {
    return NextResponse.json({ error: "Failed to retrieve violations" }, { status: 500 });
  }
});
