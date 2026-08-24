import { NextResponse, type NextRequest } from "next/server";
import { and, desc, eq } from "drizzle-orm";
import {
  db,
  guardrailLogs,
  guardrails,
  remediationTasks,
  repos,
  type RemediationTaskStatus,
  type GuardrailLogSeverity,
} from "@/db";
import { withRole, type RouteParams } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";
import { startAutoFixWorkflow } from "@/lib/temporal";
import {
  createRemediationTriggerSchema,
  remediationTasksQuerySchema,
  type RemediationTaskItem,
} from "@/lib/validations/remediation";
import { logAuditAction } from "@/lib/audit-logger";

export const dynamic = "force-dynamic";

async function resolveTargetRepoId(params?: RouteParams): Promise<string | null> {
  if (!params) return null;
  const resolved = await Promise.resolve(params);
  const rawId = resolved?.repoId || resolved?.id;
  const targetId = Array.isArray(rawId) ? rawId[0] : rawId;
  return targetId && isValidUuid(targetId) ? targetId : null;
}

/**
 * GET /api/orgs/[orgId]/repos/[repoId]/remediations
 *
 * Fetches all remediation_tasks for the repository, joined with the guardrail_logs and guardrails
 * tables so the UI can display what rule was violated and what file is being fixed.
 * Ordered by created_at DESC.
 * Accessible to any member with at least viewer role.
 */
export const GET = withRole("viewer", async (req: NextRequest, { orgId, params }) => {
  const targetRepoId = await resolveTargetRepoId(params);
  if (!targetRepoId) {
    return NextResponse.json({ error: "Invalid repository ID format" }, { status: 400 });
  }

  const { searchParams } = new URL(req.url);
  const parseResult = remediationTasksQuerySchema.safeParse({
    limit: searchParams.get("limit") ?? undefined,
    status: searchParams.get("status") ?? undefined,
  });

  if (!parseResult.success) {
    return NextResponse.json(
      { error: "Invalid query parameters", details: parseResult.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const { limit, status } = parseResult.data;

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

    const conditions = [
      eq(remediationTasks.orgId, orgId),
      eq(remediationTasks.repoId, targetRepoId),
    ];

    if (status) {
      conditions.push(eq(remediationTasks.status, status as RemediationTaskStatus));
    }

    const rows = await db
      .select({
        id: remediationTasks.id,
        orgId: remediationTasks.orgId,
        repoId: remediationTasks.repoId,
        guardrailLogId: remediationTasks.guardrailLogId,
        status: remediationTasks.status,
        prUrl: remediationTasks.prUrl,
        prNumber: remediationTasks.prNumber,
        errorMessage: remediationTasks.errorMessage,
        createdAt: remediationTasks.createdAt,
        updatedAt: remediationTasks.updatedAt,
        violation: {
          id: guardrailLogs.id,
          filePath: guardrailLogs.filePath,
          severity: guardrailLogs.severity,
          message: guardrailLogs.message,
          pullRequestNumber: guardrailLogs.pullRequestNumber,
          guardrailId: guardrails.id,
          guardrailName: guardrails.name,
        },
      })
      .from(remediationTasks)
      .leftJoin(guardrailLogs, eq(remediationTasks.guardrailLogId, guardrailLogs.id))
      .leftJoin(guardrails, eq(guardrailLogs.guardrailId, guardrails.id))
      .where(and(...conditions))
      .orderBy(desc(remediationTasks.createdAt))
      .limit(limit);

    const tasks: RemediationTaskItem[] = rows.map((r) => ({
      id: r.id,
      orgId: r.orgId,
      repoId: r.repoId,
      guardrailLogId: r.guardrailLogId,
      status: r.status as RemediationTaskStatus,
      prUrl: r.prUrl,
      prNumber: r.prNumber,
      errorMessage: r.errorMessage,
      createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
      updatedAt: r.updatedAt instanceof Date ? r.updatedAt.toISOString() : String(r.updatedAt),
      violation: r.violation?.id
        ? {
            id: r.violation.id,
            filePath: r.violation.filePath,
            severity: r.violation.severity as GuardrailLogSeverity,
            message: r.violation.message,
            pullRequestNumber: r.violation.pullRequestNumber,
            guardrailName: r.violation.guardrailName ?? "Custom Policy",
            guardrailId: r.violation.guardrailId,
          }
        : null,
    }));

    return NextResponse.json({ success: true, tasks }, { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      {
        error: "Failed to list remediation tasks",
        details: err?.message || "Internal database error",
      },
      { status: 500 }
    );
  }
});

/**
 * POST /api/orgs/[orgId]/repos/[repoId]/remediations
 *
 * Creates a manual remediation trigger for a guardrail violation.
 * Gated to maintainers and owners.
 * Enforces idempotency: verifies no task exists for the given guardrailLogId before creating one.
 * Inserts a new row into remediation_tasks with status = 'pending' and kicks off AutoFixWorkflow.
 */
export const POST = withRole("maintainer", async (req: NextRequest, { user, orgId, params }) => {
  const targetRepoId = await resolveTargetRepoId(params);
  if (!targetRepoId) {
    return NextResponse.json({ error: "Invalid repository ID format" }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  const parsed = createRemediationTriggerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  const { guardrailLogId } = parsed.data;

  try {
    // 1. Verify repo belongs to org
    const [repo] = await db
      .select({ id: repos.id, fullName: repos.fullName, isActive: repos.isActive })
      .from(repos)
      .where(and(eq(repos.id, targetRepoId), eq(repos.orgId, orgId)))
      .limit(1);

    if (!repo) {
      return NextResponse.json(
        { error: "Repository not found in this organization" },
        { status: 404 }
      );
    }

    // 2. Verify guardrail violation log exists and belongs to this repo & org
    const [violationRow] = await db
      .select({
        id: guardrailLogs.id,
        filePath: guardrailLogs.filePath,
        message: guardrailLogs.message,
        severity: guardrailLogs.severity,
        guardrailName: guardrails.name,
      })
      .from(guardrailLogs)
      .leftJoin(guardrails, eq(guardrailLogs.guardrailId, guardrails.id))
      .where(
        and(
          eq(guardrailLogs.id, guardrailLogId),
          eq(guardrailLogs.repoId, targetRepoId),
          eq(guardrailLogs.orgId, orgId)
        )
      )
      .limit(1);

    if (!violationRow) {
      return NextResponse.json(
        { error: "Guardrail violation log not found for this repository" },
        { status: 404 }
      );
    }

    // 3. Idempotency Check: verify no existing remediation task for this violation
    const [existingTask] = await db
      .select({ id: remediationTasks.id, status: remediationTasks.status })
      .from(remediationTasks)
      .where(eq(remediationTasks.guardrailLogId, guardrailLogId))
      .limit(1);

    if (existingTask) {
      return NextResponse.json(
        {
          error: "A remediation task already exists for this guardrail violation",
          existingTaskId: existingTask.id,
          status: existingTask.status,
        },
        { status: 409 }
      );
    }

    // 4. Insert new remediation task with status = 'pending'
    const [task] = await db
      .insert(remediationTasks)
      .values({
        orgId,
        repoId: targetRepoId,
        guardrailLogId,
        status: "pending",
      })
      .returning();

    // 5. Asynchronously trigger the AutoFixWorkflow
    await startAutoFixWorkflow({
      taskId: task.id,
      guardrailLogId,
      repoId: targetRepoId,
      orgId,
      filePath: violationRow.filePath,
      ruleName: violationRow.guardrailName ?? undefined,
      violationMessage: violationRow.message,
      triggeredByUserId: user.id,
    });

    // 6. Record audit log
    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "remediation.created",
      targetType: "remediation_task",
      targetId: task.id,
      metadata: {
        repoId: targetRepoId,
        guardrailLogId,
        filePath: violationRow.filePath,
      },
    });

    return NextResponse.json(
      {
        success: true,
        task: {
          id: task.id,
          orgId: task.orgId,
          repoId: task.repoId,
          guardrailLogId: task.guardrailLogId,
          status: task.status,
          prUrl: task.prUrl,
          prNumber: task.prNumber,
          errorMessage: task.errorMessage,
          createdAt:
            task.createdAt instanceof Date ? task.createdAt.toISOString() : String(task.createdAt),
          updatedAt:
            task.updatedAt instanceof Date ? task.updatedAt.toISOString() : String(task.updatedAt),
        },
      },
      { status: 201 }
    );
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      { error: "Failed to trigger auto-remediation", details: err?.message || "Internal error" },
      { status: 500 }
    );
  }
});
