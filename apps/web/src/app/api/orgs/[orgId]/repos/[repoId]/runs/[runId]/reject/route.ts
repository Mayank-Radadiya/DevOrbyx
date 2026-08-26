import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, repos, runs } from "@/db";
import { withRole, type RouteParams } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";
import { signalRunWorkflow } from "@/lib/temporal";
import { rejectRunSchema } from "@/lib/validations/run";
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
 * POST /api/orgs/[orgId]/repos/[repoId]/runs/[runId]/reject
 * Task 70: Maintainer+ rejects a plan awaiting review. Signals the Temporal
 * RunWorkflow (`reject`) and records the reason. Guarded to
 * `awaiting_approval` only.
 */
export const POST = withRole("maintainer", async (req: NextRequest, ctx) => {
  const { user, orgId } = ctx;
  const { repoId: targetRepoId, runId } = await resolveIds(ctx.params);
  if (!targetRepoId || !runId) {
    return NextResponse.json({ error: "Invalid ID format" }, { status: 400 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = rejectRunSchema.safeParse(body ?? {});
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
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

    await signalRunWorkflow(runId, "reject", user.id, parsed.data.reason ?? null);

    await db
      .update(runs)
      .set({ status: "rejected", rejectionReason: parsed.data.reason ?? "Rejected by maintainer" })
      .where(eq(runs.id, runId));

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "run.rejected",
      targetType: "run",
      targetId: runId,
      metadata: { repoId: targetRepoId, reason: parsed.data.reason ?? null },
    });

    return NextResponse.json({ success: true, status: "rejected" }, { status: 200 });
  } catch (error: unknown) {
    // Task 70/80: workflow already completed/expired → structured 409, not a 500.
    const err = error as { name?: string; message?: string };
    if (err?.name === "WorkflowNotFoundError") {
      return NextResponse.json({ error: "Run workflow is no longer active" }, { status: 409 });
    }
    return NextResponse.json(
      { error: "Failed to reject run", details: err?.message || "Internal error" },
      { status: 500 }
    );
  }
});
