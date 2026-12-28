import { NextResponse, type NextRequest } from "next/server";
import { and, eq, inArray, isNull, notInArray } from "drizzle-orm";
import { db, issues, orgMemberships, repos, runs, users } from "@/db";
import { getServerSession } from "@/lib/auth-utils";
import { isValidUuid } from "@/lib/rbac";
import { createForbiddenResponse } from "@/lib/api-middlewares";
import { enforceOrgIpAllowlist } from "@/lib/ip-allowlist";
import { startRunWorkflow, TERMINAL_RUN_STATUS_LIST, WorkflowIdReusePolicy } from "@/lib/temporal";
import { logAuditAction } from "@/lib/audit-logger";
import { checkMultiRateLimit, createRateLimitResponse } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

/**
 * POST /api/claim/[issueId] — Task 167 public claim flow.
 *
 * Authenticated users only (GitHub OAuth via Better Auth session or PAT).
 * Only open, unassigned issues on active public repos are claimable.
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

  // Use the current membership so a newly joined member is subject to the org's network policy.
  try {
    const [membership] = await db
      .select({ membershipId: orgMemberships.id })
      .from(orgMemberships)
      .where(and(eq(orgMemberships.orgId, row.orgId), eq(orgMemberships.userId, session.user.id)))
      .limit(1);
    if (membership) {
      const denial = await enforceOrgIpAllowlist(req, row.orgId);
      if (denial) return denial;
    }
  } catch (error) {
    console.error("[Claim API] Failed to evaluate organization membership", error);
    return createForbiddenResponse("Forbidden: Authorization evaluation failed");
  }

  // Pre-flight: one active run per issue (mirrors Task 155 plan-route guard).
  const [activeRun] = await db
    .select({ id: runs.id })
    .from(runs)
    .where(and(eq(runs.issueId, issueId), notInArray(runs.status, [...TERMINAL_RUN_STATUS_LIST])))
    .limit(1);
  if (activeRun) {
    return NextResponse.json(
      { error: "An active run is already in progress for this issue" },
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

  // Make eligibility part of the write so concurrent claims cannot replace an assignee.
  const [assignedIssue] = await db
    .update(issues)
    .set({ assigneeUserId: session.user.id, assigneeGithubUsername: githubUsername })
    .where(
      and(
        eq(issues.id, issueId),
        eq(issues.state, "open"),
        isNull(issues.assigneeUserId),
        isNull(issues.assigneeGithubUsername),
        inArray(
          issues.repoId,
          db
            .select({ id: repos.id })
            .from(repos)
            .where(
              and(eq(repos.id, row.repoId), eq(repos.isActive, true), eq(repos.isPrivate, false))
            )
        )
      )
    )
    .returning({ id: issues.id });
  if (!assignedIssue) {
    return NextResponse.json({ error: "Issue is no longer available to claim" }, { status: 409 });
  }

  // Governance lives in the owning org; billing attribution (Task 169) is
  // resolved read-side via getBillingOrgId — runs.orgId stays the owning org
  // so every existing org-scoped API path keeps working.
  let runId: string | undefined;
  let workflowId: string;
  try {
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
    runId = run.id;

    const handle = await startRunWorkflow({
      runId,
      repoId: row.repoId,
      orgId: row.orgId,
      title: row.issueTitle,
      body: row.issueBody ?? "",
      issueId,
      workflowId: `run-issue-${issueId}`,
      workflowIdReusePolicy: WorkflowIdReusePolicy.WORKFLOW_ID_REUSE_POLICY_REJECT_DUPLICATE,
      triggeredByUserId: session.user.id,
    });
    workflowId = handle.workflowId;
  } catch (temporalErr: unknown) {
    try {
      if (runId) {
        await db.delete(runs).where(eq(runs.id, runId));
      }
      // Release only the assignment this call made.
      await db
        .update(issues)
        .set({ assigneeUserId: null, assigneeGithubUsername: null })
        .where(
          and(
            eq(issues.id, issueId),
            eq(issues.assigneeUserId, session.user.id),
            eq(issues.assigneeGithubUsername, githubUsername)
          )
        );
    } catch (cleanupError) {
      console.error("[Claim API] Failed to clean up an incomplete claim", cleanupError);
    }
    const terr = temporalErr as { name?: string; message?: string };
    if (terr?.message?.includes("already started") || terr?.name?.includes("AlreadyStarted")) {
      return NextResponse.json(
        { error: "A workflow execution is already active for this issue" },
        { status: 409 }
      );
    }
    throw temporalErr;
  }

  // A started workflow owns the claim even if persisting its handle fails.
  await db.update(runs).set({ temporalWorkflowId: workflowId }).where(eq(runs.id, runId));

  await logAuditAction({
    orgId: row.orgId,
    actorId: session.user.id,
    action: "issue.claimed",
    targetType: "issue",
    targetId: issueId,
    metadata: { repoId: row.repoId, runId, via: "public-claim" },
  });

  return NextResponse.json({ success: true, runId }, { status: 201 });
}
