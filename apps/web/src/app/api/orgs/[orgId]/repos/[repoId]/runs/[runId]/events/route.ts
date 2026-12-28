import { NextResponse, type NextRequest } from "next/server";
import { and, asc, eq } from "drizzle-orm";
import { db, repos, runs, agentEventLogs } from "@/db";
import { withRole, type RouteParams } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";

export const dynamic = "force-dynamic";

async function resolveIds(
  params?: RouteParams
): Promise<{ repoId: string | null; runId: string | null }> {
  if (!params) return { repoId: null, runId: null };
  const resolved = await Promise.resolve(params);
  const rawRepo = resolved?.repoId || resolved?.id;
  const repoId = Array.isArray(rawRepo) ? rawRepo[0] : rawRepo;
  const rawRun = resolved?.runId;
  const runId = Array.isArray(rawRun) ? rawRun[0] : rawRun;
  return {
    repoId: repoId && isValidUuid(repoId) ? repoId : null,
    runId: runId && isValidUuid(runId) ? runId : null,
  };
}

function toPayload(row: typeof agentEventLogs.$inferSelect) {
  return {
    id: row.id,
    run_id: row.runId,
    org_id: row.orgId,
    repo_id: row.repoId,
    timestamp: row.timestamp.toISOString(),
    event_type: row.eventType,
    summary_text: row.summaryText,
    actor_id: row.actorId,
    cost_delta: Number(row.costDelta),
  };
}

/**
 * GET /api/orgs/[orgId]/repos/[repoId]/runs/[runId]/events
 * Task 106 replay API — backfill feed; payload shape identical to SSE publish.
 */
export const GET = withRole("viewer", async (_req: NextRequest, { orgId, params }) => {
  const { repoId: targetRepoId, runId } = await resolveIds(params);
  if (!targetRepoId || !runId) {
    return NextResponse.json({ error: "Invalid ID format" }, { status: 400 });
  }

  try {
    const [owned] = await db
      .select({ id: runs.id })
      .from(runs)
      .innerJoin(repos, eq(runs.repoId, repos.id))
      .where(and(eq(runs.id, runId), eq(repos.id, targetRepoId), eq(repos.orgId, orgId)))
      .limit(1);

    if (!owned) {
      return NextResponse.json({ error: "Run not found" }, { status: 404 });
    }

    const rows = await db
      .select()
      .from(agentEventLogs)
      .where(
        and(
          eq(agentEventLogs.runId, runId),
          eq(agentEventLogs.orgId, orgId),
          eq(agentEventLogs.repoId, targetRepoId)
        )
      )
      .orderBy(asc(agentEventLogs.timestamp))
      .limit(500);

    return NextResponse.json({ events: rows.map(toPayload) }, { status: 200 });
  } catch {
    return NextResponse.json({ error: "Failed to fetch events" }, { status: 500 });
  }
});
