import { NextResponse, type NextRequest } from "next/server";
import { and, desc, eq, notInArray } from "drizzle-orm";
import { db, issues, repos, runs, users } from "@/db";
import { getServerSession } from "@/lib/auth-utils";
import { isValidUuid } from "@/lib/rbac";
import { startRunWorkflow, TERMINAL_RUN_STATUS_LIST, WorkflowIdReusePolicy } from "@/lib/temporal";
import { logAuditAction } from "@/lib/audit-logger";
import { checkMultiRateLimit, createRateLimitResponse } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST /api/claim/[issueId] — Task 167 public claim flow.
 *
 * Authenticated users only (GitHub OAuth via Better Auth session or PAT).
 * Only issues on public repos (isPrivate=false, isActive) are claimable.
 * Private/inactive repos return 404 indistinguishably (no existence leak).
 * Claims assign the issue and start plan generation through the standard
 * governance flow (Gates + maintainer approval — same Temporal workflow).
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ issueId: string }> }) {
  const session = await getServerSession(req);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Sign in with GitHub to claim issues" }, { status: 401 });
  }

  const { issueId } = await params;
  if (!isValidUuid(issueId)) {
    return NextResponse.json({ error: "Invalid issue ID" }, { status: 400 });
  }

  // Claim spam guard — same tier as dashboard run creation.
  const rlResult = await checkMultiRateLimit([
    { key: `user:${session.user.id}`, tier: "run_creation", type: "user" },
  ]);
  if (!rlResult.allowed) {
    return createRateLimitResponse(rlResult, "Rate limit exceeded for claims. Slow down.");
  }

  const [row] = await db
    .select({
      issueId: issues.id,
      issueTitle: issues.title,
      issueBody: issues.body,
      repoId: repos.id,
      orgId: repos.orgId,
      isActive: repos.isActive,
      isPrivate: repos.isPrivate,
    })
    .from(issues)
    .innerJoin(repos, eq(issues.repoId, repos.id))
    .where(eq(issues.id, issueId))
    .limit(1);

  // Fail closed: private/inactive repos look identical to missing issues.
  if (!row || row.isPrivate || !row.isActive) {
    return NextResponse.json({ error: "Issue not found" }, { status: 404 });
  }

  // Pre-flight: one active run per issue (mirrors Task 155 plan-route guard).
  const [activeRun] = await db
    .select({ id: runs.id, status: runs.status })
    .from(runs)
    .where(and(eq(runs.issueId, issueId), notInArray(runs.status, [...TERMINAL_RUN_STATUS_LIST])))
    .orderBy(desc(runs.createdAt))
    .limit(1);
  if (activeRun) {
    return NextResponse.json(
      {
        error: `An active run is already in progress for this issue (current status: ${activeRun.status})`,
        runId: activeRun.id,
        status: activeRun.status,
      },
      { status: 409 }
    );
  }

  const [dbUser] = await db
    .select({ githubUsername: users.githubUsername })
    .from(users)
    .where(eq(users.id, session.user.id))
    .limit(1);
  const githubUsername =
    dbUser?.githubUsername ?? (session.user as { githubUsername?: string }).githubUsername;
  if (!githubUsername) {
    return NextResponse.json({ error: "GitHub account not linked" }, { status: 403 });
  }

  // Assign the issue to the claimer.
  await db
    .update(issues)
    .set({ assigneeUserId: session.user.id, assigneeGithubUsername: githubUsername })
    .where(eq(issues.id, issueId));

  // Governance lives in the owning org; billing attribution (Task 169) is
  // resolved read-side via getBillingOrgId — runs.orgId stays the owning org
  // so every existing org-scoped API path keeps working.
  const [run] = await db
    .insert(runs)
    .values({
      orgId: row.orgId,
      repoId: row.repoId,
      issueId,
      status: "queued",
      triggeredByUserId: session.user.id,
    })
    .returning({ id: runs.id });

  try {
    const handle = await startRunWorkflow({
      runId: run.id,
      repoId: row.repoId,
      orgId: row.orgId,
      title: row.issueTitle,
      body: row.issueBody ?? "",
      issueId,
      workflowId: `run-issue-${issueId}`,
      workflowIdReusePolicy: WorkflowIdReusePolicy.WORKFLOW_ID_REUSE_POLICY_REJECT_DUPLICATE,
      triggeredByUserId: session.user.id,
    });
    await db.update(runs).set({ temporalWorkflowId: handle.workflowId }).where(eq(runs.id, run.id));
  } catch (temporalErr: unknown) {
    await db
      .delete(runs)
      .where(eq(runs.id, run.id))
      .catch(() => {});
    const terr = temporalErr as { name?: string; message?: string };
    if (terr?.message?.includes("already started") || terr?.name?.includes("AlreadyStarted")) {
      return NextResponse.json(
        { error: "A workflow execution is already active for this issue" },
        { status: 409 }
      );
    }
    throw temporalErr;
  }

  await logAuditAction({
    orgId: row.orgId,
    actorId: session.user.id,
    action: "issue.claimed",
    targetType: "issue",
    targetId: issueId,
    metadata: { repoId: row.repoId, runId: run.id, via: "public-claim" },
  });

  return NextResponse.json({ success: true, runId: run.id }, { status: 201 });
}
