import { NextResponse, type NextRequest } from "next/server";
import { and, desc, eq, notInArray } from "drizzle-orm";
import { db, issues, repos, runs } from "@/db";
import { withRole } from "@/lib/api-middlewares";
import { startRunWorkflow, TERMINAL_RUN_STATUS_LIST, WorkflowIdReusePolicy } from "@/lib/temporal";
import { isValidUuid } from "@/lib/rbac";
import { createRunSchema } from "@/lib/validations/run";
import { logAuditAction } from "@/lib/audit-logger";
import { checkMultiRateLimit, createRateLimitResponse } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST /api/repos/:repoId/issues/:issueId/plan (Task 68 spec path)
 *
 * Creates a run row for the issue (status `queued`) and starts the Temporal
 * RunWorkflow. Issue title/body are pulled from the DB when not supplied.
 * Includes pre-flight database check and Temporal workflow idempotency guards (Task 155).
 */
export const POST = withRole("contributor", async (req: NextRequest, { user, orgId, params }) => {
  // Rate limiting (Task 150): Restrict plan generation calls to protect LLM budget
  if (req.headers.get("x-ratelimit-checked") !== "true") {
    const rlResult = await checkMultiRateLimit([
      { key: `user:${user.id}`, tier: "plan_generation", type: "user" },
      { key: `org:${orgId}`, tier: "plan_generation", type: "org" },
    ]);

    if (!rlResult.allowed) {
      return createRateLimitResponse(
        rlResult,
        "Rate limit exceeded for plan generation. Please slow down to preserve LLM capacity."
      );
    }
  }
  const resolved = (await params) ?? {};
  const rawRepo = Array.isArray(resolved.repoId) ? resolved.repoId[0] : resolved.repoId;
  const rawIssue = Array.isArray(resolved.issueId) ? resolved.issueId[0] : resolved.issueId;
  if (!rawRepo || !rawIssue || !isValidUuid(rawRepo) || !isValidUuid(rawIssue)) {
    return NextResponse.json({ error: "Invalid repository or issue ID" }, { status: 400 });
  }

  const body = await req.json().catch(() => ({}));
  const hasPayload = !!body && typeof body === "object" && Object.keys(body).length > 0;
  const parsed = createRunSchema.safeParse(body ?? {});
  if (!parsed.success && hasPayload) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  try {
    const [row] = await db
      .select({
        repoId: repos.id,
        issueTitle: issues.title,
        issueBody: issues.body,
      })
      .from(repos)
      .innerJoin(issues, eq(issues.repoId, repos.id))
      .where(
        and(
          eq(issues.id, rawIssue),
          eq(repos.id, rawRepo),
          eq(repos.orgId, orgId),
          eq(repos.isActive, true)
        )
      )
      .limit(1);

    if (!row) {
      return NextResponse.json(
        { error: "Repository or issue not found in this organization" },
        { status: 404 }
      );
    }

    // Task 155: Pre-Flight Database Check
    // Reject if there is already an active (non-terminal) run in progress for this issue
    const [activeRun] = await db
      .select({ id: runs.id, status: runs.status })
      .from(runs)
      .where(
        and(
          eq(runs.issueId, rawIssue),
          eq(runs.repoId, row.repoId),
          notInArray(runs.status, [...TERMINAL_RUN_STATUS_LIST])
        )
      )
      .orderBy(desc(runs.createdAt))
      .limit(1);

    if (activeRun) {
      return NextResponse.json(
        {
          error: `An active run is already in progress for this issue (current status: ${activeRun.status})`,
          run_id: activeRun.id,
          runId: activeRun.id,
          status: activeRun.status,
        },
        { status: 409 }
      );
    }

    const title = parsed.success ? parsed.data.title : "";
    const issueBody = parsed.success ? (parsed.data.body ?? "") : "";
    const [run] = await db
      .insert(runs)
      .values({
        repoId: row.repoId,
        issueId: rawIssue,
        status: "queued",
        triggeredByUserId: user.id,
      })
      .returning({ id: runs.id });

    let handle;
    try {
      handle = await startRunWorkflow({
        runId: run.id,
        repoId: row.repoId,
        orgId,
        title: title || row.issueTitle || "",
        body: issueBody || row.issueBody || "",
        issueId: rawIssue,
        workflowId: `run-issue-${rawIssue}`,
        workflowIdReusePolicy: WorkflowIdReusePolicy.WORKFLOW_ID_REUSE_POLICY_REJECT_DUPLICATE,
        triggeredByUserId: user.id,
      });
    } catch (temporalErr: unknown) {
      // Clean up newly created run row so it doesn't leave an orphaned 'queued' run in DB
      await db
        .delete(runs)
        .where(eq(runs.id, run.id))
        .catch(() => {});

      const err = temporalErr as { name?: string; message?: string };
      const isAlreadyStarted =
        err?.name === "WorkflowExecutionAlreadyStartedError" ||
        err?.message?.includes("WorkflowExecutionAlreadyStartedError") ||
        err?.message?.includes("already started");

      if (isAlreadyStarted) {
        // Race condition: another concurrent request started a workflow with this ID
        // Fetch the in-progress active run to return its run_id
        const [inProgressRun] = await db
          .select({ id: runs.id, status: runs.status })
          .from(runs)
          .where(
            and(
              eq(runs.issueId, rawIssue),
              eq(runs.repoId, row.repoId),
              notInArray(runs.status, [...TERMINAL_RUN_STATUS_LIST])
            )
          )
          .orderBy(desc(runs.createdAt))
          .limit(1);

        return NextResponse.json(
          {
            error: "A workflow execution is already active for this issue",
            run_id: inProgressRun?.id ?? run.id,
            runId: inProgressRun?.id ?? run.id,
            status: inProgressRun?.status ?? "active",
          },
          { status: 409 }
        );
      }

      throw temporalErr;
    }

    await db.update(runs).set({ temporalWorkflowId: handle.workflowId }).where(eq(runs.id, run.id));

    await logAuditAction({
      orgId,
      actorId: user.id,
      action: "run.created",
      targetType: "run",
      targetId: run.id,
      metadata: { repoId: row.repoId, issueId: rawIssue, via: "issue-plan-route" },
    });

    return NextResponse.json({ success: true, runId: run.id, run_id: run.id }, { status: 201 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      { error: "Failed to start plan generation", details: err?.message || "Internal error" },
      { status: 500 }
    );
  }
});
