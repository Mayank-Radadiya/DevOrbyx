import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, repos, runs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { signalRunWorkflow } from "@/lib/temporal";

function resolveTargetRepoId(raw: string | string[] | undefined): string | null {
  if (typeof raw === "string") return raw;
  if (Array.isArray(raw) && raw.length > 0) return raw[0];
  return null;
}

/**
 * Task 92 — Resume a budget-paused run. Sends the `resume_budget` signal so
 * the Temporal workflow continues the agent loop from its saved step count
 * instead of restarting (which would re-spend consumed budget).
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
  if (row.status !== "paused_budget_exceeded") {
    return NextResponse.json(
      { error: `Run is not budget-paused (current status: ${row.status})` },
      { status: 409 }
    );
  }

  await signalRunWorkflow(runId, "resume_budget", user.id);
  await db
    .update(runs)
    .set({ status: "executing", updatedAt: new Date() })
    .where(eq(runs.id, runId));
  await logAuditAction({
    orgId,
    actorId: user.id,
    action: "run.budget_resumed",
    targetType: "run",
    targetId: runId,
    metadata: { resumedBy: user.id },
  });

  return NextResponse.json({ success: true });
});
