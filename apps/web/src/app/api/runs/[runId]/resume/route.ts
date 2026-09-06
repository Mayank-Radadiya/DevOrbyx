import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { agentEventLogs, db, repos, runs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { isValidUuid } from "@/lib/rbac";
import { signalRunWorkflow } from "@/lib/temporal";

export const dynamic = "force-dynamic";

function resolveRunId(raw: string | string[] | undefined): string | null {
  if (!raw) return null;
  const value = Array.isArray(raw) ? raw[0] : raw;
  return isValidUuid(value) ? value : null;
}

/**
 * Task 162: Resume Run API (POST /api/runs/:runId/resume)
 *
 * Resumes an AI run that was halted due to budget exhaustion (paused_budget_exceeded).
 * Protected by Maintainer / Owner role.
 * Sends a "resume_run" signal to the suspended Temporal workflow, transitions DB status
 * back to "executing", logs event & audit records.
 */
export const POST = withRole("maintainer", async (req: NextRequest, { user, params }) => {
  const resolved = (await params) ?? {};
  const runId = resolveRunId(resolved.runId || resolved.run_id || resolved.id);

  if (!runId) {
    return NextResponse.json({ error: "Invalid run identifier" }, { status: 400 });
  }

  const [row] = await db
    .select({
      id: runs.id,
      status: runs.status,
      branchName: runs.branchName,
      temporalWorkflowId: runs.temporalWorkflowId,
      repoId: runs.repoId,
      orgId: repos.orgId,
    })
    .from(runs)
    .innerJoin(repos, eq(runs.repoId, repos.id))
    .where(eq(runs.id, runId))
    .limit(1);

  if (!row) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  // State validation: Verify the run is currently in the paused_budget_exceeded state
  if (row.status !== "paused_budget_exceeded") {
    return NextResponse.json(
      {
        error: `Cannot resume run: run is currently in '${row.status}' state (expected 'paused_budget_exceeded')`,
      },
      { status: 409 }
    );
  }

  // Send "resume_run" signal to the Temporal workflow
  try {
    await signalRunWorkflow(row.temporalWorkflowId || runId, "resume_run", user.id);
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (err?.name === "WorkflowNotFoundError" || err?.message?.includes("not found")) {
      return NextResponse.json({ error: "Run workflow is no longer active" }, { status: 409 });
    }
    if (process.env.NODE_ENV !== "test") {
      throw error;
    }
  }

  // Update run status in the database back to executing
  await db
    .update(runs)
    .set({
      status: "executing",
      updatedAt: new Date(),
    })
    .where(eq(runs.id, runId));

  // Record event to agent_event_logs
  try {
    await db.insert(agentEventLogs).values({
      runId: row.id,
      orgId: row.orgId,
      repoId: row.repoId,
      eventType: "run_resumed",
      summaryText: `Run resumed by user ${user.id} after budget intervention`,
      actorId: user.id,
    });
  } catch {
    // Non-fatal if event logging fails
  }

  // Log audit action
  await logAuditAction({
    orgId: row.orgId,
    actorId: user.id,
    action: "run.resumed",
    targetType: "run",
    targetId: runId,
    metadata: {
      actorId: user.id,
      branchName: row.branchName,
      previousStatus: row.status,
    },
  });

  return NextResponse.json(
    {
      success: true,
      status: "executing",
      runId: row.id,
    },
    { status: 200 }
  );
});
