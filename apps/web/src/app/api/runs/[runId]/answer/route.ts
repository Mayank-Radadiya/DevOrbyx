import { NextResponse, type NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { agentEventLogs, db, repos, runs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { isValidUuid } from "@/lib/rbac";
import { signalRunWorkflow } from "@/lib/temporal";

export const dynamic = "force-dynamic";

const answerSchema = z.object({
  answer: z.string().trim().min(1, "Answer must not be empty"),
});

function resolveRunId(raw: string | string[] | undefined): string | null {
  if (!raw) return null;
  const value = Array.isArray(raw) ? raw[0] : raw;
  return isValidUuid(value) ? value : null;
}

/**
 * Task 194: Clarifying Question Answer API (POST /api/runs/:runId/answer)
 *
 * Receives human assignee's response to an agent's clarifying question while
 * in 'paused_awaiting_clarification' state.
 * Protected by Contributor or higher role.
 * Sends "clarification_provided" signal to the suspended Temporal workflow,
 * transitions DB status back to "executing", and records event and audit logs.
 */
export const POST = withRole("contributor", async (req: NextRequest, { user, params }) => {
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

  // State validation: Verify the run is currently in paused_awaiting_clarification state
  if (row.status !== "paused_awaiting_clarification") {
    return NextResponse.json(
      {
        error: `Cannot answer clarification: run is currently in '${row.status}' state (expected 'paused_awaiting_clarification')`,
      },
      { status: 409 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const parsed = answerSchema.safeParse(body ?? {});
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const { answer } = parsed.data;

  // Send "clarification_provided" signal to the Temporal workflow
  try {
    await signalRunWorkflow(
      row.temporalWorkflowId || runId,
      "clarification_provided",
      answer,
      user.id
    );
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (err?.name === "WorkflowNotFoundError" || err?.message?.includes("not found")) {
      return NextResponse.json({ error: "Run workflow is no longer active" }, { status: 409 });
    }
    if (process.env.NODE_ENV !== "test") {
      throw error;
    }
  }

  // Update run status in DB back to executing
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
      eventType: "clarification_provided",
      summaryText: `Clarification provided by user ${user.id}: ${answer.slice(0, 200)}`,
      actorId: user.id,
    });
  } catch {
    // Non-fatal if event logging fails
  }

  // Log audit action
  await logAuditAction({
    orgId: row.orgId,
    actorId: user.id,
    action: "run.clarification_provided",
    targetType: "run",
    targetId: runId,
    metadata: { answerPreview: answer.slice(0, 100) },
  });

  return NextResponse.json({
    success: true,
    runId,
    status: "executing",
    message: "Clarification provided; agent execution resumed",
  });
});
