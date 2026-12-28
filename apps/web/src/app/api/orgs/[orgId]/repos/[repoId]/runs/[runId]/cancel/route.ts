import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, repos, runs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { getInternalApiSecret } from "@/lib/internal-auth";
import { cancelRunWorkflow } from "@/lib/temporal";

function resolveTargetRepoId(raw: string | string[] | undefined): string | null {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw) && raw.length > 0) return raw[0];
  return null;
}

/** Statuses that are already terminal and cannot be cancelled. */
const TERMINAL_STATUSES = new Set([
  "completed",
  "cancelled",
  "rejected",
  "auto_rejected",
  "paused_rogue_agent_rollback",
  "test_failed",
  "pr_opened",
  "human_takeover",
]);

/**
 * Task 94 — Cancel a run. Cancels the Temporal workflow (the workflow handles
 * cancellation cooperatively and tears its sandbox down before completing),
 * then marks the row cancelled.
 */
export const POST = withRole("maintainer", async (req, { user, orgId, params }) => {
  const resolved = (await params) ?? {};
  const repoId = resolveTargetRepoId(resolved.repoId);
  const runId = resolveTargetRepoId(resolved.runId);
  if (!repoId || !runId) {
    return NextResponse.json({ error: "Invalid repository or run identifier" }, { status: 400 });
  }

  const [row] = await db
    .select({ id: runs.id, status: runs.status })
    .from(runs)
    .innerJoin(repos, eq(runs.repoId, repos.id))
    .where(and(eq(runs.id, runId), eq(repos.id, repoId), eq(repos.orgId, orgId)))
    .limit(1);

  if (!row) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }
  if (TERMINAL_STATUSES.has(row.status)) {
    return NextResponse.json(
      { error: `Run is already terminal (current status: ${row.status})` },
      { status: 409 }
    );
  }

  try {
    await cancelRunWorkflow(runId);
  } catch {
    // Workflow may have already completed between the guard and here —
    // cancellation is best-effort; the DB transition below still holds.
  }

  const internalSecret = getInternalApiSecret();
  if (internalSecret) {
    try {
      const agentBase = process.env.PORT_AGENT
        ? `http://localhost:${process.env.PORT_AGENT}`
        : "http://localhost:8000";
      // Guaranteed host-side container removal regardless of workflow state:
      // activities inside a cancelled Temporal workflow cannot tear down.
      await fetch(`${agentBase}/api/internal/runs/${runId}/teardown`, {
        method: "POST",
        headers: {
          "X-Internal-Secret": internalSecret,
        },
      });
    } catch {
      // best-effort
    }
  } else {
    console.warn("Sandbox teardown skipped: INTERNAL_API_SECRET is not configured");
  }
  await db
    .update(runs)
    .set({
      status: "cancelled",
      rejectionReason: "Cancelled by user",
      updatedAt: new Date(),
    })
    .where(eq(runs.id, runId));
  await logAuditAction({
    orgId,
    actorId: user.id,
    action: "run.cancelled",
    targetType: "run",
    targetId: runId,
    metadata: { cancelledBy: user.id },
  });

  return NextResponse.json({ success: true });
});
