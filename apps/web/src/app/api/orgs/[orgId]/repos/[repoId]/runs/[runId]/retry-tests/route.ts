import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, repos, runs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { logAuditAction } from "@/lib/audit-logger";
import { signalRunWorkflow } from "@/lib/temporal";
import { isValidUuid } from "@/lib/rbac";

function resolveTargetRepoId(raw: string | string[] | undefined): string | null {
  if (!raw) return null;
  const value = Array.isArray(raw) ? raw[0] : raw;
  return isValidUuid(value) ? value : null;
}

/**
 * Task 98 — Retry a failed testing phase. Signals the paused workflow to
 * re-run the test/lint commands after a maintainer fixed them.
 */
export const POST = withRole("contributor", async (req: NextRequest, { user, orgId, params }) => {
  const resolved = (await params) ?? {};
  const repoId = resolveTargetRepoId(resolved.repoId);
  const runId = resolveTargetRepoId(resolved.runId);
  if (!repoId || !runId) {
    return NextResponse.json({ error: "Invalid identifiers" }, { status: 400 });
  }

  const [runRow] = await db
    .select({ id: runs.id, status: runs.status })
    .from(runs)
    .innerJoin(repos, eq(runs.repoId, repos.id))
    .where(and(eq(runs.id, runId), eq(repos.id, repoId), eq(repos.orgId, orgId)))
    .limit(1);

  if (!runRow) {
    return NextResponse.json({ error: "Run not found" }, { status: 404 });
  }

  if (runRow.status !== "test_failed") {
    return NextResponse.json(
      {
        error: `Run is not in a retriable state (current status: ${runRow.status})`,
      },
      { status: 409 }
    );
  }

  await signalRunWorkflow(runId, "retry_tests", user.id);

  await db.update(runs).set({ status: "testing", updatedAt: new Date() }).where(eq(runs.id, runId));

  await logAuditAction({
    orgId,
    actorId: user.id,
    action: "run.tests_retried",
    targetType: "run",
    targetId: runId,
    metadata: {},
  });

  return NextResponse.json({ success: true });
});
