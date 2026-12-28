import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, asc, desc, eq } from "drizzle-orm";
import { ArrowLeft } from "lucide-react";
import { db, agentEventLogs, budgetCaps, repos, runs, runSnapshots } from "@/db";
import { getServerSession } from "@/lib/auth";
import { getUserOrgRole } from "@/lib/rbac";
import { Badge } from "@/components/ui/badge";
import {
  RunReviewView,
  type RunDetail,
  type TestResultView,
  type TestingResultsView,
} from "@/components/repos/run-review-view";
import { estimateRunCost } from "@/lib/cost-estimator";
import { getBillingOrgId } from "@/lib/claim";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ runId: string }>;
}): Promise<Metadata> {
  const { runId } = await params;
  return {
    title: `My Claim ${runId.slice(0, 8)} | DevOrbit`,
    description: "Track your claimed issue: plan review, execution progress, final PR.",
  };
}

/**
 * Tasks 167-168 — Contributor-facing run tracking.
 * Visible to the claimer (triggeredBy) or any member of the owning org.
 * Non-member claimers render as `contributor`: RunReviewView lets them steer
 * the plan (NL edit) but hides approve/reject (maintainer-only, server-enforced).
 */
export default async function TrackRunPage({ params }: { params: Promise<{ runId: string }> }) {
  const { runId } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/track/${runId}`);
  }

  const [run] = await db
    .select({
      id: runs.id,
      orgId: runs.orgId,
      repoId: runs.repoId,
      status: runs.status,
      issueId: runs.issueId,
      triggeredByUserId: runs.triggeredByUserId,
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
    .where(eq(runs.id, runId))
    .limit(1);

  if (!run) {
    notFound();
  }

  const [repo] = await db
    .select({
      id: repos.id,
      orgId: repos.orgId,
      fullName: repos.fullName,
      isSponsored: repos.isSponsored,
      sponsorOrgId: repos.sponsorOrgId,
    })
    .from(repos)
    .where(eq(repos.id, run.repoId))
    .limit(1);

  if (!repo) {
    notFound();
  }

  const orgRole = await getUserOrgRole(session.user.id, repo.orgId);
  const isClaimer = run.triggeredByUserId === session.user.id;

  // Fail closed: strangers see the same 404 as a missing run.
  if (!orgRole && !isClaimer) {
    notFound();
  }

  // Claimer without membership tracks as contributor: steer yes, approve no.
  const viewRole = orgRole ?? "contributor";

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

  // Task 169: sponsored repos draw from the sponsor's budget cap, not the claimer's.
  const billingOrgId = getBillingOrgId(repo);
  const [orgCap] = await db
    .select({ capAmount: budgetCaps.capAmount, currentSpend: budgetCaps.currentSpend })
    .from(budgetCaps)
    .where(and(eq(budgetCaps.orgId, billingOrgId), eq(budgetCaps.capType, "per_org_monthly")))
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
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
          <Link
            href="/explore"
            className="flex items-center gap-1.5 text-muted-foreground text-sm hover:text-foreground transition-colors"
          >
            <ArrowLeft className="size-4" />
            <span>Back to explore</span>
          </Link>
          <h1 className="flex flex-wrap items-center gap-2.5 text-2xl font-bold tracking-tight text-foreground">
            <span>My claim</span>
            <Badge variant="secondary" className="font-mono text-xs font-normal">
              {repo.fullName}
            </Badge>
            {repo.isSponsored ? <Badge variant="secondary">Sponsored compute</Badge> : null}
          </h1>
          <p className="max-w-2xl text-muted-foreground text-sm">
            Plan review, execution progress, and final PR. You can steer the plan in natural
            language — only maintainers approve.
          </p>
        </div>

        <RunReviewView
          orgId={repo.orgId}
          repoId={repo.id}
          runId={run.id}
          initialRun={runDetail}
          costEstimate={costEstimate}
          remainingBudget={remainingBudget}
          userRole={viewRole}
          repoFullName={repo.fullName}
          snapshots={snapshotRows}
          testResults={testResults}
          preflightReview={runDetail.preflightReview}
          initialEvents={initialEvents}
        />
      </div>
    </div>
  );
}
