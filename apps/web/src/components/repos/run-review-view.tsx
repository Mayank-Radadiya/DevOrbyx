"use client";

import { Check, Loader2, RefreshCw, X } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
    <div className="space-y-6">
      <RunReviewOverview
        run={run}
        autoRejected={autoRejected}
        costEstimate={costEstimate}
        remainingBudget={remainingBudget}
      />
      <RunReviewActivity
        events={events}
        connected={connected}
        loading={loading}
        snapshots={snapshots}
        repoFullName={repoFullName}
      />
      <RunReviewPlan plan={run.plan} />
      <RunReviewTesting status={status} testResults={testResults} />
      {/* Task 182: AI Review card sits below Testing; live refresh wins over initial. */}
      <AiReviewSummary findings={run.preflightReview ?? preflightReview ?? null} />
      <RunReviewInterventions
        status={status}
        run={run}
        canAnswer={canParticipate}
        canDecide={canDecide}
        actions={actions}
      />

      {awaiting && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Steer the plan</CardTitle>
            <CardDescription>
              Describe what to change; the agent regenerates the plan before you decide.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <Textarea
              value={steerInstruction}
              onChange={(e) => setSteerInstruction(e.target.value)}
              placeholder="e.g. Skip the database migration; keep changes inside src/services only."
              maxLength={2000}
              disabled={!canSteer || busy !== null}
            />
            <Button onClick={() => void steer()} disabled={!canSteer || busy !== null}>
              {busy === "steer" ? (
                <Loader2 className="size-4 animate-spin" />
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
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <RefreshCw className="size-4" />
          )}
          <span>Regenerate Plan</span>
        </Button>
      )}

      {status === "test_failed" && canDecide && (
        <Button onClick={() => void retryTests()} disabled={busy !== null}>
          {busy === "retry" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <RefreshCw className="size-4" />
          )}
          <span>Retry tests</span>
        </Button>
      )}

      {canRerun && !awaiting && !autoRejected && (
        <Button variant="outline" onClick={() => void rerun()} disabled={busy !== null}>
          {busy === "rerun" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <RefreshCw className="size-4" />
          )}
          <span>Rerun from issue</span>
        </Button>
      )}

      {canSubmitDecision && (
        <form
          action={decisionAction}
          className="flex flex-wrap items-start gap-3"
          data-testid="run-decision-form"
        >
          <div className="space-y-1">
            <input type="hidden" name="action" value="approve" />
            <Button type="submit" disabled={decisionPending}>
              {decisionPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <Check className="size-4" />
              )}
              <span>Approve plan</span>
            </Button>
            {decisionState?.action === "approve" && decisionState.error && (
              <p data-testid="approve-error" className="max-w-xs text-xs text-destructive">
                {decisionState.error}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <input type="hidden" name="action" value="reject" />
            <input type="hidden" name="reason" value="" />
            <Button type="submit" variant="outline" disabled={decisionPending}>
              {decisionPending ? (
                <Loader2 className="size-4 animate-spin" />
              ) : (
                <X className="size-4" />
              )}
              <span>Reject</span>
            </Button>
            {decisionState?.action === "reject" && decisionState.error && (
              <p data-testid="reject-error" className="max-w-xs text-xs text-destructive">
                {decisionState.error}
              </p>
            )}
          </div>
        </form>
      )}

      {(run.planEditHistory?.length ?? 0) > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Edit history</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {run.planEditHistory!.map((h, i) => (
              <p key={i} className="text-muted-foreground text-xs">
                <span className="font-mono">{new Date(h.timestamp).toLocaleString()}</span>
                {h.editorUserId ? ` — ${h.editorUserId.slice(0, 8)}` : ""}
                {h.comment ? ` — ${h.comment}` : ""}
              </p>
            ))}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
