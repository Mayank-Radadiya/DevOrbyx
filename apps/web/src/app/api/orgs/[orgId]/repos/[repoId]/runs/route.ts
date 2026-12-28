import { NextResponse, type NextRequest } from "next/server";
import { and, desc, eq, notInArray } from "drizzle-orm";
import { db, issues, repos, runs } from "@/db";
import { withRole, type RouteParams } from "@/lib/api-middlewares";
import { isValidUuid } from "@/lib/rbac";
import { startRunWorkflow, TERMINAL_RUN_STATUS_LIST, WorkflowIdReusePolicy } from "@/lib/temporal";
import { createRunSchema } from "@/lib/validations/run";
import { logAuditAction } from "@/lib/audit-logger";
import { checkMultiRateLimit, createRateLimitResponse } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const MAX_RUNS = 100;

async function resolveTargetRepoId(params?: RouteParams): Promise<string | null> {
  if (!params) return null;
  const resolved = await Promise.resolve(params);
  const rawId = resolved?.repoId || resolved?.id;
  const targetId = Array.isArray(rawId) ? rawId[0] : rawId;
  return targetId && isValidUuid(targetId) ? targetId : null;
}

/**
 * POST /api/orgs/[orgId]/repos/[repoId]/runs
 *
 * Task 68: creates a run row (status `queued`) and starts the Temporal
 * RunWorkflow, which generates the work plan (Task 67) and parks the run at
 * `awaiting_approval`.
 */
export const POST = withRole("contributor", async (req: NextRequest, { user, orgId, params }) => {
  // Rate limiting (Task 150): Restrict frequency of new run dispatch requests
  if (req.headers.get("x-ratelimit-checked") !== "true") {
    const rlResult = await checkMultiRateLimit([
      { key: `user:${user.id}`, tier: "run_creation", type: "user" },
      { key: `org:${orgId}`, tier: "run_creation", type: "org" },
    ]);

    if (!rlResult.allowed) {
      return createRateLimitResponse(
        rlResult,
        "Rate limit exceeded for run creation. Please wait before dispatching new runs."
      );
    }
  }

  const targetRepoId = await resolveTargetRepoId(params);
  if (!targetRepoId) {
    return NextResponse.json({ error: "Invalid repository ID format" }, { status: 400 });
  }

  const body = await req.json().catch(() => null);
  const parsed = createRunSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten().fieldErrors },
      { status: 400 }
    );
  }

  try {
    const [repo] = await db
      .select({ id: repos.id })
      .from(repos)
      .where(and(eq(repos.id, targetRepoId), eq(repos.orgId, orgId), eq(repos.isActive, true)))
      .limit(1);

    if (!repo) {
      return NextResponse.json(
        { error: "Repository not found in this organization" },
        { status: 404 }
      );
    }

    const issueId = parsed.data.issueId ?? null;
    if (issueId) {
      const [issue] = await db
        .select({ id: issues.id })
        .from(issues)
        .where(and(eq(issues.id, issueId), eq(issues.repoId, targetRepoId)))
        .limit(1);
      if (!issue) {
        return NextResponse.json({ error: "Issue not found in this repository" }, { status: 404 });
      }

      // Check for an active run within the authorized repository, including on legacy data.
      const [activeRun] = await db
        .select({ id: runs.id, status: runs.status })
        .from(runs)
        .where(
          and(
            eq(runs.issueId, issueId),
            eq(runs.repoId, targetRepoId),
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
    }

    const [run] = await db
      .insert(runs)
      .values({
        repoId: targetRepoId,
        issueId,
        status: "queued",
        triggeredByUserId: user.id,
      })
      .returning({ id: runs.id });

    let handle;
    try {
      handle = await startRunWorkflow({
        runId: run.id,
        repoId: targetRepoId,
        orgId,
        title: parsed.data.title,
        body: parsed.data.body,
        issueId: issueId ?? undefined,
        workflowId: issueId ? `run-issue-${issueId}` : undefined,
        workflowIdReusePolicy: WorkflowIdReusePolicy.WORKFLOW_ID_REUSE_POLICY_REJECT_DUPLICATE,
        triggeredByUserId: user.id,
      });
    } catch (temporalErr: unknown) {
      await db
        .delete(runs)
        .where(eq(runs.id, run.id))
        .catch(() => {});

      const terr = temporalErr as { name?: string; message?: string };
      const isAlreadyStarted =
        terr?.name === "WorkflowExecutionAlreadyStartedError" ||
        terr?.message?.includes("WorkflowExecutionAlreadyStartedError") ||
        terr?.message?.includes("already started");

      if (isAlreadyStarted && issueId) {
        const [inProgressRun] = await db
          .select({ id: runs.id, status: runs.status })
          .from(runs)
          .where(
            and(
              eq(runs.issueId, issueId),
              eq(runs.repoId, targetRepoId),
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
      metadata: { repoId: targetRepoId },
    });

    return NextResponse.json({ success: true, runId: run.id }, { status: 201 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      { error: "Failed to start run", details: err?.message || "Internal error" },
      { status: 500 }
    );
  }
});

/**
 * GET /api/orgs/[orgId]/repos/[repoId]/runs
 * Lists runs for the repository (newest first, plan blobs excluded).
 */
export const GET = withRole("viewer", async (_req: NextRequest, { orgId, params }) => {
  const targetRepoId = await resolveTargetRepoId(params);
  if (!targetRepoId) {
    return NextResponse.json({ error: "Invalid repository ID format" }, { status: 400 });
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

    const rows = await db
      .select({
        id: runs.id,
        status: runs.status,
        issueId: issues.id,
        modelName: runs.modelName,
        totalCost: runs.totalCost,
        branchName: runs.branchName,
        rejectionReason: runs.rejectionReason,
        prUrl: runs.prUrl,
        prNumber: runs.prNumber,
        createdAt: runs.createdAt,
        updatedAt: runs.updatedAt,
      })
      .from(runs)
      .leftJoin(issues, and(eq(issues.id, runs.issueId), eq(issues.repoId, runs.repoId)))
      .where(eq(runs.repoId, targetRepoId))
      .orderBy(desc(runs.createdAt))
      .limit(MAX_RUNS);

    // ponytail: hard cap of 100 runs; paginate if lists grow
    return NextResponse.json({ success: true, runs: rows }, { status: 200 });
  } catch (error: unknown) {
    const err = error as { message?: string };
    return NextResponse.json(
      { error: "Failed to list runs", details: err?.message || "Internal database error" },
      { status: 500 }
    );
  }
});
