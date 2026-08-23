import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, repos, runs } from "@/db";
import { withRole, type RouteParams } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";
import { signalRunWorkflow } from "@/lib/temporal";
import { logAuditAction } from "@/lib/audit-logger";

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
 * POST /api/orgs/[orgId]/repos/[repoId]/runs/[runId]/approve
 * Task 70: Maintainer+ approves a plan awaiting review. Signals the Temporal
 * RunWorkflow (`approve`) and records the approver. Guarded to
 * `awaiting_approval` only.
 */
export const POST = withRole("maintainer", async (_req: NextRequest, ctx) => {
  const { user, orgId } = ctx;
  const { repoId: targetRepoId, runId } = await resolveIds(ctx.params);
  if (!targetRepoId || !runId) {
    return NextResponse.json({ error: "Invalid ID format" }, { status: 400 });
  }

  try {
    const [run] = await db
      .select({ id: runs.id, status: runs.status })
      .from(runs)
      .innerJoin(repos, eq(runs.repoId, repos.id))
      .where(and(eq(runs.id, runId), eq(repos.id, targetRepoId), eq(repos.orgId, orgId)))
      .limit(1);

    if (!run) {
      return NextResponse.json({ error: "Run not found" }, { status: 404 });
    }
    if (run.status !== "awaiting_approval") {
      return NextResponse.json(
        { error: `Run is not awaiting approval (current status: ${run.status})` },
        { status: 409 }
      );
    }

    await signalRunWorkflow(runId, "approve", user.id);

    await db
      .update(runs)
      .set({ status: "approved", approvedByUserId: user.id })
      .where(eq(runs.id, runId));

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "run.approved",
      targetType: "run",
      targetId: runId,
      metadata: { repoId: targetRepoId },
    });

    return NextResponse.json({ success: true, status: "approved" }, { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      { error: "Failed to approve run", details: err?.message || "Internal error" },
      { status: 500 }
    );
  }
});
