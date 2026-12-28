import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { Building2, ChevronRight, GitBranch } from "lucide-react";
import {
  db,
  agentEventLogs,
  budgetCaps,
  orgs,
  orgMemberships,
  repos,
  runs,
  runSnapshots,
} from "@/db";
import { asc } from "drizzle-orm";
import { getServerSession } from "@/lib/auth";
import { Badge } from "@/components/ui/badge";
import {
  RunReviewView,
  type RunDetail,
  type TestResultView,
  type TestingResultsView,
} from "@/components/repos/run-review-view";
import { estimateRunCost } from "@/lib/cost-estimator";

export const dynamic = "force-dynamic";

interface RunDetailPageProps {
  params: Promise<{
    slug: string;
    repoId: string;
    runId: string;
  }>;
}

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
    .where(and(eq(runs.id, runId), eq(runs.repoId, repo.id)))
    .limit(1);

  if (!run) {
    notFound();
  }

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
    .where(and(eq(budgetCaps.orgId, org.id), eq(budgetCaps.capType, "per_org_monthly")))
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
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
            <Link
              href={`/dashboard/${org.slug}`}
              className="flex items-center gap-1.5 hover:text-foreground transition-colors"
            >
              <Building2 className="size-4" />
              <span>{org.name}</span>
            </Link>
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <Link
              href={`/dashboard/${org.slug}/repos/${repo.id}/runs`}
              className="font-mono hover:text-foreground transition-colors"
            >
              {repo.fullName}
            </Link>
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <span className="flex items-center gap-1.5 font-mono font-medium text-foreground">
              <GitBranch className="size-4" />
              <span>run {run.id.slice(0, 8)}</span>
            </span>
          </div>

          <div>
            <h1 className="flex flex-wrap items-center gap-2.5 text-2xl font-bold tracking-tight text-foreground">
              <span>Run Review</span>
              <Badge variant="secondary" className="font-mono text-xs font-normal">
                {repo.fullName}
              </Badge>
            </h1>
          </div>
        </div>

        <RunReviewView
          orgId={org.id}
          repoId={repo.id}
          runId={run.id}
          initialRun={runDetail}
          costEstimate={costEstimate}
          remainingBudget={remainingBudget}
          userRole={userMembership.role}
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
