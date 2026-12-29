import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { agentEventLogs, db, repos, runs } from "@/db";
import { withResourceRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { getInternalApiSecret } from "@/lib/internal-auth";
import { notifyTakeover } from "@/lib/notifications";
import { isValidUuid } from "@/lib/rbac";
import { signalRunWorkflow } from "@/lib/temporal";

export const dynamic = "force-dynamic";

const TERMINAL_STATUSES = new Set(["completed", "cancelled", "human_takeover"]);

function resolveRunId(raw: string | string[] | undefined): string | null {
  if (!raw) return null;
  const value = Array.isArray(raw) ? raw[0] : raw;
  return isValidUuid(value) ? value : null;
}

/**
 * Task 143/145: Human Takeover API (POST /api/runs/:runId/takeover)
 *
 * Soft handoff mechanism for maintainers to take over stuck/failed runs.
 * Signals Temporal workflow, preserves GitHub branch, terminates sandbox compute,
 * transitions DB status to `human_takeover`, logs audit/agent events, and dispatches
 * handoff notification to organization maintainers and owners with progress summary.
 */
export const POST = withResourceRole("maintainer", async (_req, { user, orgId, params }) => {
  const resolved = (await params) ?? {};
  const runId = resolveRunId(resolved.runId || resolved.run_id || resolved.id);
  const repoId = Array.isArray(resolved.repoId) ? resolved.repoId[0] : resolved.repoId;

  if (!runId) {
    return NextResponse.json({ error: "Invalid run identifier" }, { status: 400 });
  }
  if (
    (resolved.repoId !== undefined && !isValidUuid(repoId)) ||
    (resolved.orgId !== undefined && resolved.orgId !== orgId)
  ) {
    return NextResponse.json(
      { error: "Invalid organization or repository identifier" },
      { status: 400 }
    );
  }

  const [row] = await db
    .select({
      id: runs.id,
      status: runs.status,
      branchName: runs.branchName,
      temporalWorkflowId: runs.temporalWorkflowId,
      repoId: runs.repoId,
      orgId: repos.orgId,
      fullName: repos.fullName,
      defaultBranch: repos.defaultBranch,
    })
    .from(runs)
    .innerJoin(repos, eq(runs.repoId, repos.id))
    .where(
      and(eq(runs.id, runId), eq(repos.orgId, orgId), repoId ? eq(repos.id, repoId) : undefined)
    )
    .limit(1);

  if (!row) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  // State validation: Run must have an active GitHub branch (e.g. not auto_rejected before branch creation)
  if (!row.branchName) {
    return NextResponse.json(
      { error: "Cannot takeover run: no active branch exists on GitHub" },
      { status: 400 }
    );
  }

  // Terminal state check: 409 Conflict if already terminal
  if (TERMINAL_STATUSES.has(row.status)) {
    return NextResponse.json(
      { error: `Run is already in a terminal state (current status: ${row.status})` },
      { status: 409 }
    );
  }

  // Signal the Temporal workflow
  try {
    await signalRunWorkflow(runId, "human_takeover", user.id);
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (err?.name === "WorkflowNotFoundError" || err?.message?.includes("not found")) {
      return NextResponse.json({ error: "Run workflow is no longer active" }, { status: 409 });
    }
    if (process.env.NODE_ENV !== "test") {
      throw error;
    }
  }

  // Host-side guaranteed sandbox removal (best effort)
  const internalSecret = getInternalApiSecret();
  if (internalSecret) {
    try {
      const agentBase = process.env.PORT_AGENT
        ? `http://localhost:${process.env.PORT_AGENT}`
        : "http://localhost:8000";
      await fetch(`${agentBase}/api/internal/runs/${runId}/teardown`, {
        method: "POST",
        headers: {
          "X-Internal-Secret": internalSecret,
        },
      });
    } catch {
      // best-effort host-side teardown
    }
  } else {
    console.warn("Sandbox teardown skipped: INTERNAL_API_SECRET is not configured");
  }

  // Transition DB status to human_takeover
  await db
    .update(runs)
    .set({
      status: "human_takeover",
      updatedAt: new Date(),
    })
    .where(eq(runs.id, runId));

  // Write event to agent_event_logs capturing the maintainer actorId
  try {
    await db.insert(agentEventLogs).values({
      runId: row.id,
      orgId: row.orgId,
      repoId: row.repoId,
      eventType: "human_takeover_initiated",
      summaryText: `Human takeover initiated by user ${user.id}`,
      actorId: user.id,
    });
  } catch {
    // Non-fatal if logging fails
  }

  // Log audit action
  await logAuditAction({
    orgId: row.orgId,
    actorId: user.id,
    action: "run.human_takeover",
    targetType: "run",
    targetId: runId,
    metadata: {
      actorId: user.id,
      branchName: row.branchName,
      previousStatus: row.status,
    },
  });

  // Dispatch takeover notification to organization Maintainers & Owners (Task 145)
  let notificationResult = { count: 0, summary: "", actionUrl: "" };
  try {
    notificationResult = await notifyTakeover({
      runId: row.id,
      orgId: row.orgId,
      repoId: row.repoId,
      repoFullName: row.fullName,
      branchName: row.branchName,
      defaultBranch: row.defaultBranch,
      actorId: user.id,
    });
  } catch (notifyErr) {
    // Non-fatal if notification delivery fails
    console.error("[Takeover Route] notifyTakeover error:", notifyErr);
  }

  return NextResponse.json(
    {
      success: true,
      status: "human_takeover",
      branchName: row.branchName,
      summary: notificationResult.summary,
      actionUrl: notificationResult.actionUrl,
      notifiedCount: notificationResult.count,
    },
    { status: 200 }
  );
});
