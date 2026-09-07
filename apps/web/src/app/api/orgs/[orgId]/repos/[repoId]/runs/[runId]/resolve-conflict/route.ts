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
 * Task 184 — Resolve a merge-conflict-paused run. Sends the `resolve_conflict`
 * signal on a best-effort basis; the DB flip to `executing` below is the
 * resume, so the run proceeds even if no workflow is listening.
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
  if (row.status !== "paused_conflict_handoff") {
    return NextResponse.json(
      { error: `Run is not conflict-paused (current status: ${row.status})` },
      { status: 409 }
    );
  }

  try {
    await signalRunWorkflow(runId, "resolve_conflict", user.id);
  } catch (error: unknown) {
    const err = error as { name?: string; message?: string };
    if (err?.name === "WorkflowNotFoundError") {
      return NextResponse.json({ error: "Run workflow is no longer active" }, { status: 409 });
    }
    throw error;
  }
  await db
    .update(runs)
    .set({ status: "executing", updatedAt: new Date() })
    .where(eq(runs.id, runId));
  await logAuditAction({
    orgId,
    actorId: user.id,
    action: "run.conflict_resolved",
    targetType: "run",
    targetId: runId,
    metadata: { resolvedBy: user.id },
  });

  return NextResponse.json({ success: true });
});
