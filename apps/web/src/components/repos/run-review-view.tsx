"use client";

import { Check, Loader2, RefreshCw, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { AiReviewSummary } from "@/components/repos/ai-review-summary";
import type { RunReviewViewProps } from "./run-review-types";
import { getRunReviewPermissions } from "./run-review-helpers";
import { RunReviewActivity } from "./run-review-activity";
import { RunReviewInterventions } from "./run-review-interventions";
import { RunReviewOverview } from "./run-review-overview";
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
}: RunReviewViewProps) {
  const { run, refresh, events, connected, loading } = useRunReviewState({
    orgId,
    repoId,
    runId,
    initialRun,
    initialEvents,
  });
  const actions = useRunReviewActions({ orgId, repoId, runId, runStatus: run.status, refresh });
  const {
    status,
    busy,
    decisionState,
    decisionAction,
    decisionPending,
    steerInstruction,
    setSteerInstruction,
    steer,
    regenerate,
    retryTests,
    rerun,
  } = actions;
  const {
    awaiting,
    autoRejected,
    canDecide,
    canParticipate,
    canSubmitDecision,
    canSteer,
    canRerun,
  } = getRunReviewPermissions(userRole, status, run.issueId);

  return (
    <div className="min-w-0 space-y-6">
      <RunReviewOverview
        run={run}
        autoRejected={autoRejected}
        costEstimate={costEstimate}
        remainingBudget={remainingBudget}
      />
      <RunReviewInterventions
        status={status}
        run={run}
        canAnswer={canParticipate}
        canDecide={canDecide}
        actions={actions}
      />

      <div className="grid min-w-0 items-start gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 space-y-4">
          <RunReviewPlan plan={run.plan} />
          {canSubmitDecision && (
            <form
              action={decisionAction}
              className="flex min-w-0 flex-wrap items-start gap-3"
              data-testid="run-decision-form"
            >
              <div className="min-w-0 space-y-2">
                <Button type="submit" name="action" value="approve" disabled={decisionPending}>
                  {decisionPending ? (
                    <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
                  ) : (
                    <Check className="size-4" />
                  )}
                  <span>Approve plan</span>
                </Button>
                {decisionState?.action === "approve" && decisionState.error && (
                  <Alert
                    variant="destructive"
                    data-testid="approve-error"
                    className="max-w-xs wrap-anywhere"
                  >
                    {decisionState.error}
                  </Alert>
                )}
              </div>
              <div className="min-w-0 space-y-2">
                <input type="hidden" name="reason" value="" />
                <Button
                  type="submit"
                  name="action"
                  value="reject"
                  variant="outline"
                  disabled={decisionPending}
                >
                  {decisionPending ? (
                    <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
                  ) : (
                    <X className="size-4" />
                  )}
                  <span>Reject</span>
                </Button>
                {decisionState?.action === "reject" && decisionState.error && (
                  <Alert
                    variant="destructive"
                    data-testid="reject-error"
                    className="max-w-xs wrap-anywhere"
                  >
                    {decisionState.error}
                  </Alert>
                )}
              </div>
            </form>
          )}

          {awaiting && (
            <Card>
              <CardHeader className="p-4 sm:p-6">
                <h2 className="text-base font-semibold">Steer the plan</h2>
                <CardDescription className="max-w-prose">
                  Describe what to change; the agent regenerates the plan before you decide.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 px-4 pb-4 sm:px-6 sm:pb-6">
                <Textarea
                  value={steerInstruction}
                  onChange={(e) => setSteerInstruction(e.target.value)}
                  aria-label="Steering instructions"
                  placeholder="e.g. Skip the database migration; keep changes inside src/services only."
                  maxLength={2000}
                  disabled={!canSteer || busy !== null}
                />
                <Button
                  variant="outline"
                  className="h-auto min-h-9 max-w-full py-1.5 whitespace-normal text-start"
                  onClick={() => void steer()}
                  disabled={!canSteer || busy !== null}
                >
                  {busy === "steer" ? (
                    <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
                  ) : (
                    <RefreshCw className="size-4" />
                  )}
                  <span>Regenerate with steering</span>
                </Button>
              </CardContent>
            </Card>
          )}

          {autoRejected && canParticipate && (
            <Button onClick={() => void regenerate()} disabled={busy !== null}>
              {busy === "regen" ? (
                <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
              ) : (
                <RefreshCw className="size-4" />
              )}
              <span>Regenerate Plan</span>
            </Button>
          )}

          {status === "test_failed" && canDecide && (
            <Button onClick={() => void retryTests()} disabled={busy !== null}>
              {busy === "retry" ? (
                <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
              ) : (
                <RefreshCw className="size-4" />
              )}
              <span>Retry tests</span>
            </Button>
          )}

          {canRerun && !awaiting && !autoRejected && (
            <Button variant="outline" onClick={() => void rerun()} disabled={busy !== null}>
              {busy === "rerun" ? (
                <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
              ) : (
                <RefreshCw className="size-4" />
              )}
              <span>Rerun from issue</span>
            </Button>
          )}

          {(run.planEditHistory?.length ?? 0) > 0 && (
            <Card>
              <CardHeader className="p-4 sm:p-6">
                <h2 className="text-base font-semibold">Edit history</h2>
              </CardHeader>
              <CardContent className="space-y-2 px-4 pb-4 sm:px-6 sm:pb-6">
                {run.planEditHistory!.map((h, i) => (
                  <p key={i} className="text-xs wrap-anywhere text-muted-foreground">
                    <span className="font-mono tabular-nums">
                      {new Date(h.timestamp).toLocaleString()}
                    </span>
                    {h.editorUserId ? ` — ${h.editorUserId.slice(0, 8)}` : ""}
                    {h.comment ? ` — ${h.comment}` : ""}
                  </p>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
        <div className="min-w-0 space-y-6 wrap-anywhere">
          <RunReviewActivity
            events={events}
            connected={connected}
            loading={loading}
            snapshots={snapshots}
            repoFullName={repoFullName}
          />
          <RunReviewTesting status={status} testResults={testResults} />
          {/* Task 182: AI Review card sits below Testing; live refresh wins over initial. */}
          <AiReviewSummary findings={run.preflightReview ?? preflightReview ?? null} />
        </div>
      </div>
    </div>
  );
}
