import { NextResponse, type NextRequest } from "next/server";
import { and, desc, eq, sql } from "drizzle-orm";
import {
  db,
  guardrailLogs,
  guardrails,
  remediationTasks,
  repos,
  type GuardrailLogSeverity,
} from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { guardrailLogsQuerySchema, type GuardrailLogItem } from "@/lib/validations/guardrail";

export const dynamic = "force-dynamic";

/**
 * GET /api/orgs/[orgId]/guardrails/logs
 *
 * Protected with `withRole('viewer')` (accessible to viewers, contributors, maintainers, owners).
 *
 * Immutability Guarantee:
 * Security Guardrail Observability Logs are strictly immutable, append-only records.
 * No PUT, PATCH, or DELETE endpoints are provided.
 *
 * Features:
 * - Scoped strictly to the requested organization (`org_id == orgId`) for multi-tenant isolation.
 * - LEFT JOIN on `guardrails` and `repos` tables to resolve rule titles and repository details.
 * - Supports pagination via `limit` (default 20, max 100) and `offset` / `page`.
 * - Optional filters: `guardrail_id` / `guardrailId`, `repo_id` / `repoId`, and `severity`.
 * - Orders violations chronologically descending (`created_at DESC`).
 */
export const GET = withRole("viewer", async (req: NextRequest, { orgId }) => {
  const { searchParams } = new URL(req.url);

  const rawParams = {
    limit: searchParams.get("limit") ?? undefined,
    offset: searchParams.get("offset") ?? undefined,
    page: searchParams.get("page") ?? undefined,
    guardrail_id: searchParams.get("guardrail_id") ?? undefined,
    guardrailId: searchParams.get("guardrailId") ?? undefined,
    repo_id: searchParams.get("repo_id") ?? undefined,
    repoId: searchParams.get("repoId") ?? undefined,
    severity: searchParams.get("severity") ?? undefined,
  };

  const parseResult = guardrailLogsQuerySchema.safeParse(rawParams);
  if (!parseResult.success) {
    return NextResponse.json(
      {
        error: "Invalid query parameters",
        details: parseResult.error.flatten().fieldErrors,
      },
      { status: 400 }
    );
  }

  const {
    limit,
    offset: rawOffset,
    page,
    guardrail_id,
    guardrailId,
    repo_id,
    repoId,
    severity,
  } = parseResult.data;

  const offset = page ? (page - 1) * limit : rawOffset;
  const filterGuardrailId = guardrail_id || guardrailId;
  const filterRepoId = repo_id || repoId;

  try {
    const conditions = [eq(guardrailLogs.orgId, orgId)];

    if (filterGuardrailId) {
      conditions.push(eq(guardrailLogs.guardrailId, filterGuardrailId));
    }

    if (filterRepoId) {
      conditions.push(eq(guardrailLogs.repoId, filterRepoId));
    }

    if (severity) {
      conditions.push(eq(guardrailLogs.severity, severity as GuardrailLogSeverity));
    }

    const whereClause = and(...conditions);

    // 1. Fetch total count matching query criteria for pagination
    const [countResult] = await db
      .select({ count: sql<number>`count(*)::int` })
      .from(guardrailLogs)
      .where(whereClause);

    const total = Number(countResult?.count ?? 0);

    // 2. Fetch paginated guardrail logs with joined guardrail, repository, and remediation task
    const rows = await db
      .select({
        id: guardrailLogs.id,
        orgId: guardrailLogs.orgId,
        repoId: guardrailLogs.repoId,
        guardrailId: guardrailLogs.guardrailId,
        pullRequestNumber: guardrailLogs.pullRequestNumber,
        filePath: guardrailLogs.filePath,
        severity: guardrailLogs.severity,
        message: guardrailLogs.message,
        createdAt: guardrailLogs.createdAt,
        repo: {
          id: repos.id,
          fullName: repos.fullName,
        },
        guardrail: {
          id: guardrails.id,
          name: guardrails.name,
          severity: guardrails.severity,
        },
        remediationTask: {
          id: remediationTasks.id,
          status: remediationTasks.status,
          prUrl: remediationTasks.prUrl,
          prNumber: remediationTasks.prNumber,
        },
      })
      .from(guardrailLogs)
      .leftJoin(guardrails, eq(guardrailLogs.guardrailId, guardrails.id))
      .leftJoin(repos, eq(guardrailLogs.repoId, repos.id))
      .leftJoin(remediationTasks, eq(guardrailLogs.id, remediationTasks.guardrailLogId))
      .where(whereClause)
      .orderBy(desc(guardrailLogs.createdAt))
      .limit(limit)
      .offset(offset);

    const logs: GuardrailLogItem[] = rows.map((r: any) => ({
      id: r.id,
      orgId: r.orgId,
      repoId: r.repoId,
      guardrailId: r.guardrailId,
      pullRequestNumber: r.pullRequestNumber,
      filePath: r.filePath,
      severity: r.severity as GuardrailLogSeverity,
      message: r.message,
      createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt,
      repo: r.repo?.id ? r.repo : null,
      guardrail: r.guardrail?.id ? r.guardrail : null,
      remediationTask: r.remediationTask?.id ? r.remediationTask : null,
    }));

    return NextResponse.json({
      logs,
      data: logs,
      pagination: {
        total,
        limit,
        offset,
        hasMore: offset + limit < total,
      },
    });
  } catch (error) {
    console.error(`[GuardrailLogs] Error fetching logs for org ${orgId}:`, error);
    return NextResponse.json({ error: "Failed to fetch guardrail logs" }, { status: 500 });
  }
});
