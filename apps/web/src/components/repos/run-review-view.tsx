"use client";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { AiReviewSummary } from "@/components/repos/ai-review-summary";
import type { RunReviewViewProps } from "./run-review-types";
import { RunReviewActivity } from "./run-review-activity";
import { RunReviewDecision } from "./run-review-decision";
import { RunReviewDiff, RunReviewScope, RunReviewTrack } from "./run-review-evidence";
import { RunReviewHeader } from "./run-review-header";
import { RunReviewRejection, RunReviewSpend } from "./run-review-overview";
import { RunReviewPlan } from "./run-review-plan";
import { RunReviewTesting } from "./run-review-testing";
import { useRunReviewActions } from "./use-run-review-actions";
import { useRunReviewState } from "./use-run-review-state";

export type {
  GateAViolation,
  RunDetail,
  RunPlanStep,
  TestResultView,
  TestingResultsView,
} from "./run-review-types";

/**
 * Task 71 — Work Plan Review UI. Shows the generated plan while a run is
 * `awaiting_approval` and lets Maintainers approve/reject (Task 70) or any
 * active member steer the plan in natural language (Task 69).
 */
export function RunReviewView({
  orgId,
  repoId,
  runId,
  initialRun,
  userRole,
  repoFullName = "",
  snapshots = [],
  costEstimate = null,
  remainingBudget = null,
  testResults = null,
  preflightReview = null,
  initialEvents = [],
  metadata,
  monthlySpend,
  diffs = [],
}: RunReviewViewProps) {
  const {
    run,
    reportedRun,
    latestStatusEventId,
    reconciledStatusEventId,
    refreshState,
    refresh,
    events,
    connected,
    loading,
  } = useRunReviewState({
    orgId,
    repoId,
    runId,
    initialRun,
    initialEvents,
  });
  const actions = useRunReviewActions({ orgId, repoId, runId, runStatus: run.status, refresh });
  const effectiveStatus = reportedRun.status;
  const awaitingLatestPlan =
    effectiveStatus === "awaiting_approval" &&
    (refreshState !== "idle" || reconciledStatusEventId !== latestStatusEventId);
  const evidence = { run: reportedRun, events, snapshots, metadata, diffs };

  return (
    <div className="min-w-0 space-y-5">
      <RunReviewHeader run={reportedRun} repoFullName={repoFullName} metadata={metadata} />
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-4">
          <RunReviewTrack {...evidence} />
          <RunReviewDiff diffs={diffs} prUrl={reportedRun.prUrl} />
        </div>
        <aside
          aria-label="Review context"
          className="grid min-w-0 gap-3 lg:col-start-2 lg:row-span-2"
        >
          <RunReviewScope {...evidence} />
          <RunReviewSpend run={run} {...{ costEstimate, remainingBudget, monthlySpend }} />
          {awaitingLatestPlan &&
            (refreshState === "error" ? (
              <Alert variant="warning" data-testid="run-plan-refresh-error">
                <AlertDescription>
                  <p>
                    The latest plan could not be loaded. Reload it before reviewing or approving.
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    className="mt-3"
                    onClick={() => void refresh()}
                  >
                    Retry loading plan
                  </Button>
                </AlertDescription>
              </Alert>
            ) : (
              <p role="status" className="text-caption text-text-muted">
                Loading latest plan…
              </p>
            ))}
          {effectiveStatus === run.status && !awaitingLatestPlan && (
            <RunReviewDecision run={run} userRole={userRole} actions={actions} />
          )}
        </aside>
        <div className="grid min-w-0 gap-4 wrap-anywhere">
          <RunReviewRejection run={run} autoRejected={actions.status === "auto_rejected"} />
          <RunReviewPlan plan={run.plan} />
          {(run.planEditHistory?.length ?? 0) > 0 && (
            <Card>
              <CardHeader className="p-4 sm:p-6">
                <h2 className="text-base font-semibold">Edit history</h2>
              </CardHeader>
              <CardContent className="space-y-2 px-4 pb-4 sm:px-6 sm:pb-6">
                {run.planEditHistory!.map((h, i) => (
                  <p key={i} className="text-xs wrap-anywhere text-muted-foreground">
                    <span className="font-mono tabular-nums">
                      {new Date(h.timestamp).toLocaleString("en-US", { timeZone: "UTC" })} UTC
                    </span>
                    {h.editorUserId ? ` — ${h.editorUserId.slice(0, 8)}` : ""}
                    {h.comment ? ` — ${h.comment}` : ""}
                  </p>
                ))}
              </CardContent>
            </Card>
          )}
          <section
            aria-label="Run details"
            className="min-w-0 rounded-xl border border-hairline bg-panel p-3 sm:p-4"
          >
            <RunReviewActivity
              events={events}
              connected={connected}
              loading={loading}
              snapshots={snapshots}
              repoFullName={repoFullName}
            />
          </section>
          <RunReviewTesting status={actions.status} testResults={testResults} />
          <AiReviewSummary findings={run.preflightReview ?? preflightReview ?? null} />
        </div>
      </div>
    </div>
  );
}
