import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import {
  db,
  agentEventLogs,
  budgetCaps,
  orgs,
  orgMemberships,
  repos,
  runs,
  runSnapshots,
  users,
} from "@/db";
import { RunReviewHeader } from "@/components/repos/run-review-header";
import { getSnapshotDiffs } from "@/components/repos/run-review-snapshot-diffs";
import type { RunReviewMetadata } from "@/components/repos/run-review-types";
import { getServerSession } from "@/lib/auth";
import {
  RunReviewView,
  type RunDetail,
  type TestResultView,
  type TestingResultsView,
} from "@/components/repos/run-review-view";
import { estimateRunCost } from "@/lib/cost-estimator";
import { RunReviewLoading } from "./run-review-loading";

export const dynamic = "force-dynamic";

interface RunDetailPageProps {
  params: Promise<{
    slug: string;
    repoId: string;
    runId: string;
  }>;
}

/** Identifies the run and workspace in the browser title. */
export async function generateMetadata({ params }: RunDetailPageProps): Promise<Metadata> {
  const { slug, repoId, runId } = await params;
  return {
    title: `Run ${runId.slice(0, 8)} | ${slug} | DevOrbyx`,
    description: `Agent run detail for repository ${repoId}.`,
  };
}

/**
 * Task 71 — Work Plan review page. Shows the generated plan while the run is
 * `awaiting_approval`; approve/reject/steer actions are gated client-side by
 * role and re-enforced server-side by the API routes.
 */
export default async function RunDetailPage({ params }: RunDetailPageProps) {
  const { slug, repoId, runId } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/repos/${repoId}/runs/${runId}`);
  }

  const [org] = await db
    .select({ id: orgs.id, name: orgs.name, slug: orgs.slug })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  const [userMembership] = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!userMembership) {
    redirect("/dashboard");
  }

  const [repo] = await db
    .select({ id: repos.id, fullName: repos.fullName })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, org.id)))
    .limit(1);

  if (!repo) {
    notFound();
  }

  const [run] = await db
    .select({
      id: runs.id,
      status: runs.status,
      issueId: runs.issueId,
      createdAt: runs.createdAt,
      updatedAt: runs.updatedAt,
      approvedByUserId: runs.approvedByUserId,
      actorUsername: users.githubUsername,
      plan: runs.plan,
      planEditHistory: runs.planEditHistory,
      rejectionReason: runs.rejectionReason,
      modelName: runs.modelName,
      totalCost: runs.totalCost,
      branchName: runs.branchName,
      prUrl: runs.prUrl,
      prNumber: runs.prNumber,
      previewUrl: runs.previewUrl,
      preflightReview: runs.preflightReview,
    })
    .from(runs)
    .leftJoin(users, eq(users.id, runs.triggeredByUserId))
    .where(and(eq(runs.id, runId), eq(runs.repoId, repo.id)))
    .limit(1);

  if (!run) {
    notFound();
  }

  const metadata: RunReviewMetadata = {
    runsHref: `/dashboard/${org.slug}/repos/${repo.id}/runs`,
    createdAt: run.createdAt.toISOString(),
    actorUsername: run.actorUsername,
    approvedByUserId: run.approvedByUserId,
  };

  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-5 px-4 py-5 sm:px-8">
      <Suspense
        fallback={
          <>
            <RunReviewHeader run={run} repoFullName={repo.fullName} metadata={metadata} />
            <RunReviewLoading />
          </>
        }
      >
        <RunReviewContent
          orgId={org.id}
          repo={repo}
          run={run}
          userRole={userMembership.role}
          metadata={metadata}
        />
      </Suspense>
    </div>
  );
}

async function RunReviewContent({
  orgId,
  repo,
  run,
  userRole,
  metadata,
}: {
  orgId: string;
  repo: Pick<typeof repos.$inferSelect, "id" | "fullName">;
  run: Pick<
    typeof runs.$inferSelect,
    | "id"
    | "status"
    | "issueId"
    | "updatedAt"
    | "plan"
    | "planEditHistory"
    | "rejectionReason"
    | "modelName"
    | "totalCost"
    | "branchName"
    | "prUrl"
    | "prNumber"
    | "previewUrl"
    | "preflightReview"
  >;
  userRole: typeof orgMemberships.$inferSelect.role;
  metadata: RunReviewMetadata;
}) {
  const snapshotRows = await db
    .select({
      stepNumber: runSnapshots.stepNumber,
      repoCommitSha: runSnapshots.repoCommitSha,
      fullSystemPrompt: runSnapshots.fullSystemPrompt,
      fullUserPrompt: runSnapshots.fullUserPrompt,
      retrievedRagChunks: runSnapshots.retrievedRagChunks,
      modelName: runSnapshots.modelName,
      modelParameters: runSnapshots.modelParameters,
      rawLlmResponse: runSnapshots.rawLlmResponse,
    })
    .from(runSnapshots)
    .where(eq(runSnapshots.runId, run.id))
    .orderBy(asc(runSnapshots.stepNumber));

  // Task 98: latest lint/test outcomes for the Testing section. Each command
  // emits a tests_run event whose summary starts with "[lint]"/"[test] exit=…".
  const testEventRows = await db
    .select({ summaryText: agentEventLogs.summaryText })
    .from(agentEventLogs)
    .where(and(eq(agentEventLogs.runId, run.id), eq(agentEventLogs.eventType, "tests_run")))
    .orderBy(desc(agentEventLogs.timestamp))
    .limit(8);

  function parseTestResult(kind: "lint" | "test"): TestResultView | null {
    const row = testEventRows.find((r) => (r.summaryText ?? "").startsWith(`[${kind}]`));
    if (!row) return null;
    const text = row.summaryText ?? "";
    return { passed: /exit=0(?!\d)/.test(text) && !text.includes("timed_out=True"), output: text };
  }
  const testResults: TestingResultsView = {
    lint: parseTestResult("lint"),
    test: parseTestResult("test"),
  };

  const runDetail: RunDetail = {
    id: run.id,
    status: run.status,
    issueId: run.issueId,
    updatedAt: run.updatedAt.toISOString(),
    plan: run.plan ?? null,
    planEditHistory:
      run.planEditHistory?.map((h) => ({
        timestamp: h.timestamp,
        editorUserId: h.editorUserId,
        comment: h.comment,
      })) ?? null,
    rejectionReason: run.rejectionReason,
    modelName: run.modelName,
    totalCost: run.totalCost != null ? String(run.totalCost) : null,
    branchName: run.branchName,
    prUrl: run.prUrl,
    prNumber: run.prNumber,
    // Task 182: defensive — only well-formed arrays reach the UI.
    preflightReview: Array.isArray(run.preflightReview) ? run.preflightReview : null,
  };

  const ragChunkCount = snapshotRows.reduce(
    (n, s) => n + (Array.isArray(s.retrievedRagChunks) ? s.retrievedRagChunks.length : 0),
    0
  );

  const costEstimate = estimateRunCost(
    run.plan as Record<string, unknown> | null,
    run.modelName ?? null,
    ragChunkCount
  );

  // Task 127: remaining org monthly budget for the pre-approve estimate block.
  const [orgCap] = await db
    .select({ capAmount: budgetCaps.capAmount, currentSpend: budgetCaps.currentSpend })
    .from(budgetCaps)
    .where(and(eq(budgetCaps.orgId, orgId), eq(budgetCaps.capType, "per_org_monthly")))
    .limit(1);
  const remainingBudget =
    orgCap != null ? Number(orgCap.capAmount) - Number(orgCap.currentSpend) : null;

  const initialEventRows = await db
    .select({
      id: agentEventLogs.id,
      runId: agentEventLogs.runId,
      orgId: agentEventLogs.orgId,
      repoId: agentEventLogs.repoId,
      timestamp: agentEventLogs.timestamp,
      eventType: agentEventLogs.eventType,
      summaryText: agentEventLogs.summaryText,
      actorId: agentEventLogs.actorId,
      costDelta: agentEventLogs.costDelta,
    })
    .from(agentEventLogs)
    .where(eq(agentEventLogs.runId, run.id))
    .orderBy(asc(agentEventLogs.timestamp))
    .limit(500);

  const initialEvents = initialEventRows.map((r) => ({
    id: r.id,
    run_id: r.runId,
    org_id: r.orgId,
    repo_id: r.repoId,
    timestamp: r.timestamp.toISOString(),
    event_type: r.eventType,
    summary_text: r.summaryText,
    actor_id: r.actorId,
    cost_delta: Number(r.costDelta),
  }));

  return (
    <RunReviewView
      orgId={orgId}
      repoId={repo.id}
      runId={run.id}
      initialRun={runDetail}
      costEstimate={costEstimate}
      remainingBudget={remainingBudget}
      monthlySpend={
        orgCap ? { spent: Number(orgCap.currentSpend), cap: Number(orgCap.capAmount) } : null
      }
      metadata={metadata}
      diffs={getSnapshotDiffs(snapshotRows)}
      userRole={userRole}
      repoFullName={repo.fullName}
      snapshots={snapshotRows}
      testResults={testResults}
      preflightReview={runDetail.preflightReview}
      initialEvents={initialEvents}
    />
  );
}
