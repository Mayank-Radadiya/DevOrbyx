import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, repos, runs } from "@/db";
import { withRole, type RouteParams } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";
import { signalRunWorkflow } from "@/lib/temporal";
import { planEditSchema } from "@/lib/validations/run";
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
 * POST /api/orgs/[orgId]/repos/[repoId]/runs/[runId]/plan/edit
 * Task 69: natural-language plan steering. Signals the Temporal RunWorkflow
 * (`edit_plan`); the workflow regenerates the plan with the steering
 * instruction and appends to `plan_edit_history`. Only valid while the run is
 * still awaiting approval.
 */
export const POST = withRole("contributor", async (req: NextRequest, ctx) => {
  const { user, orgId } = ctx;
  const { repoId: targetRepoId, runId } = await resolveIds(ctx.params);
  if (!targetRepoId || !runId) {
    return NextResponse.json({ error: "Invalid ID format" }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  const parsed = planEditSchema.safeParse(body);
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
        {
          error: `Plan can only be steered while awaiting approval (current status: ${run.status})`,
        },
        { status: 409 }
      );
    }

    await signalRunWorkflow(runId, "edit_plan", parsed.data.instruction, user.id);

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "run.plan_edited",
      targetType: "run",
      targetId: runId,
      metadata: { repoId: targetRepoId },
    });

    // 202: accepted — regeneration happens asynchronously in the workflow.
    return NextResponse.json({ success: true, regenerating: true }, { status: 202 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      { error: "Failed to steer plan", details: err?.message || "Internal error" },
      { status: 500 }
    );
  }
});
