import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, repos, runs } from "@/db";
import { withRole, type RouteParams } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";
import { signRunEventsToken } from "@/lib/sse-token";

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

/**
 * POST /api/orgs/[orgId]/repos/[repoId]/runs/[runId]/events/token
 * Mints a short-lived HS256 token scoped to {runId, orgId} for the SSE relay.
 */
export const POST = withRole("viewer", async (_req: NextRequest, { orgId, params }) => {
  const { repoId: targetRepoId, runId } = await resolveIds(params);
  if (!targetRepoId || !runId) {
    return NextResponse.json({ error: "Invalid ID format" }, { status: 400 });
  }

  try {
    const [row] = await db
      .select({ id: runs.id })
      .from(runs)
      .innerJoin(repos, eq(runs.repoId, repos.id))
      .where(and(eq(runs.id, runId), eq(repos.id, targetRepoId), eq(repos.orgId, orgId)))
      .limit(1);

    if (!row) {
      return NextResponse.json({ error: "Run not found" }, { status: 404 });
    }

    const token = await signRunEventsToken({ runId, orgId });
    return NextResponse.json({ token }, { status: 200 });
  } catch {
    return NextResponse.json({ error: "Failed to mint token" }, { status: 500 });
  }
});
