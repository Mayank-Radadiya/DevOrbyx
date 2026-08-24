import { NextResponse, type NextRequest } from "next/server";
import { and, eq } from "drizzle-orm";
import { db, guardrailLogs, guardrails, remediationTasks, repos } from "@/db";
import { withRole, type RouteParams } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";
import { startAutoFixWorkflow } from "@/lib/temporal";
import { logAuditAction } from "@/lib/audit-logger";

export const dynamic = "force-dynamic";

async function resolveParams(
  params?: RouteParams
): Promise<{ repoId: string | null; taskId: string | null }> {
  if (!params) return { repoId: null, taskId: null };
  const resolved = await Promise.resolve(params);
  const rawRepoId = resolved?.repoId;
  const rawTaskId = resolved?.taskId;

  const repoId = Array.isArray(rawRepoId) ? rawRepoId[0] : rawRepoId;
  const taskId = Array.isArray(rawTaskId) ? rawTaskId[0] : rawTaskId;

  return {
    repoId: repoId && isValidUuid(repoId) ? repoId : null,
    taskId: taskId && isValidUuid(taskId) ? taskId : null,
  };
}

/**
 * POST /api/orgs/[orgId]/repos/[repoId]/remediations/[taskId]/retry
 *
 * Retries a failed or timed-out remediation task.
 * Updates task status to 'pending', resets error message, and kicks off AutoFixWorkflow.
 */
export const POST = withRole("maintainer", async (_req: NextRequest, { user, orgId, params }) => {
  const { repoId: targetRepoId, taskId } = await resolveParams(params);
  if (!targetRepoId || !taskId) {
    return NextResponse.json({ error: "Invalid repository or task ID format" }, { status: 400 });
  }

  try {
    const [repo] = await db
      .select({ id: repos.id })
      .from(repos)
      .where(and(eq(repos.id, targetRepoId), eq(repos.orgId, orgId)))
      .limit(1);

    if (!repo) {
      return NextResponse.json(
        { error: "Repository not found in this organization" },
        { status: 404 }
      );
    }

    const [task] = await db
      .select({
        id: remediationTasks.id,
        orgId: remediationTasks.orgId,
        repoId: remediationTasks.repoId,
        guardrailLogId: remediationTasks.guardrailLogId,
        status: remediationTasks.status,
        createdAt: remediationTasks.createdAt,
      })
      .from(remediationTasks)
      .where(
        and(
          eq(remediationTasks.id, taskId),
          eq(remediationTasks.repoId, targetRepoId),
          eq(remediationTasks.orgId, orgId)
        )
      )
      .limit(1);

    if (!task) {
      return NextResponse.json({ error: "Remediation task not found" }, { status: 404 });
    }

    // Fetch violation log details
    const [violation] = await db
      .select({
        filePath: guardrailLogs.filePath,
        message: guardrailLogs.message,
        guardrailName: guardrails.name,
      })
      .from(guardrailLogs)
      .leftJoin(guardrails, eq(guardrailLogs.guardrailId, guardrails.id))
      .where(eq(guardrailLogs.id, task.guardrailLogId))
      .limit(1);

    // Update status to pending and clear error
    const [updatedTask] = await db
      .update(remediationTasks)
      .set({
        status: "pending",
        errorMessage: null,
        updatedAt: new Date(),
      })
      .where(eq(remediationTasks.id, task.id))
      .returning();

    // Trigger workflow
    await startAutoFixWorkflow({
      taskId: updatedTask.id,
      guardrailLogId: updatedTask.guardrailLogId,
      repoId: targetRepoId,
      orgId,
      filePath: violation?.filePath,
      ruleName: violation?.guardrailName ?? undefined,
      violationMessage: violation?.message,
      triggeredByUserId: user.id,
    });

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "remediation.retried",
      targetType: "remediation_task",
      targetId: updatedTask.id,
      metadata: { repoId: targetRepoId, guardrailLogId: updatedTask.guardrailLogId },
    });

    return NextResponse.json({
      success: true,
      task: {
        id: updatedTask.id,
        orgId: updatedTask.orgId,
        repoId: updatedTask.repoId,
        guardrailLogId: updatedTask.guardrailLogId,
        status: updatedTask.status,
        prUrl: updatedTask.prUrl,
        prNumber: updatedTask.prNumber,
        errorMessage: updatedTask.errorMessage,
        createdAt:
          updatedTask.createdAt instanceof Date
            ? updatedTask.createdAt.toISOString()
            : String(updatedTask.createdAt),
        updatedAt:
          updatedTask.updatedAt instanceof Date
            ? updatedTask.updatedAt.toISOString()
            : String(updatedTask.updatedAt),
      },
    });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      { error: "Failed to retry remediation task", details: err?.message || "Internal error" },
      { status: 500 }
    );
  }
});
