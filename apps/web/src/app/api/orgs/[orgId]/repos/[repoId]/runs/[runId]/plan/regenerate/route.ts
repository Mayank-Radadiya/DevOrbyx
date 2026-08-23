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
 * POST /api/orgs/[orgId]/repos/[repoId]/runs/[runId]/plan/regenerate
 * Task 77: recovery action for auto-rejected runs. Signals `edit_plan` with a
 * neutral instruction so the workflow regenerates and re-runs Gate A.
 */
export const POST = withRole("contributor", async (_req: NextRequest, ctx) => {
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
    if (run.status !== "auto_rejected" && run.status !== "awaiting_approval") {
      return NextResponse.json(
        {
          error: `Plan can only be regenerated while awaiting approval or after auto-rejection (current status: ${run.status})`,
        },
        { status: 409 }
      );
    }

    await signalRunWorkflow(runId, "edit_plan", "Regenerate the plan.", user.id);

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "run.plan_regenerated",
      targetType: "run",
      targetId: runId,
      metadata: { repoId: targetRepoId },
    });

    // 202: accepted — regeneration + re-gating happen asynchronously in the workflow.
    return NextResponse.json({ success: true, regenerating: true }, { status: 202 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      { error: "Failed to regenerate plan", details: err?.message || "Internal error" },
      { status: 500 }
    );
  }
});
