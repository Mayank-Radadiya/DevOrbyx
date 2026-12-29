import { Check, Loader2, RefreshCw, X } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { RunReviewInterventions } from "./run-review-interventions";
import type { RunDetail, RunReviewViewProps } from "./run-review-types";
import { getRunReviewPermissions } from "./run-review-helpers";
import type { useRunReviewActions } from "./use-run-review-actions";

/** Presents the same role-gated decisions and intervention handlers in one panel. */
export function RunReviewDecision({
  run,
  userRole,
  actions,
}: {
  run: RunDetail;
  userRole: RunReviewViewProps["userRole"];
  actions: ReturnType<typeof useRunReviewActions>;
}) {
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
  const hasIntervention =
    [
      "paused_budget_exceeded",
      "paused_awaiting_clarification",
      "paused_conflict_handoff",
      "paused_rogue_agent_rollback",
    ].includes(status) ||
    (status === "test_failed" && Boolean(run.rejectionReason));
  const hasAction =
    canSubmitDecision ||
    awaiting ||
    (autoRejected && canParticipate) ||
    (status === "test_failed" && canDecide) ||
    canRerun;
  if (!hasAction && !hasIntervention) return null;

  return (
    <section
      aria-label="Decision"
      className="grid min-w-0 gap-3 rounded-xl border border-hairline bg-panel p-4"
    >
      <h2 className="text-section font-medium tracking-tight">Decision</h2>
      <RunReviewInterventions
        status={status}
        run={run}
        canAnswer={canParticipate}
        canDecide={canDecide}
        canRerun={canRerun}
        actions={actions}
      />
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
                <Check aria-hidden="true" className="size-4" />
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
                <X aria-hidden="true" className="size-4" />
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
        <div className="space-y-3 border-t border-hairline pt-3">
          <h3 className="font-medium">Steer the plan</h3>
          <p className="text-caption text-text-muted">Describe what to change before you decide.</p>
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
              <RefreshCw aria-hidden="true" className="size-4" />
            )}
            <span>Regenerate with steering</span>
          </Button>
        </div>
      )}

      {autoRejected && canParticipate && (
        <Button onClick={() => void regenerate()} disabled={busy !== null}>
          {busy === "regen" ? (
            <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
          ) : (
            <RefreshCw aria-hidden="true" className="size-4" />
          )}
          <span>Regenerate Plan</span>
        </Button>
      )}

      {status === "test_failed" && canDecide && (
        <Button onClick={() => void retryTests()} disabled={busy !== null}>
          {busy === "retry" ? (
            <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
          ) : (
            <RefreshCw aria-hidden="true" className="size-4" />
          )}
          <span>Retry tests</span>
        </Button>
      )}

      {canRerun && !awaiting && !autoRejected && (
        <Button variant="outline" onClick={() => void rerun()} disabled={busy !== null}>
          {busy === "rerun" ? (
            <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
          ) : (
            <RefreshCw aria-hidden="true" className="size-4" />
          )}
          <span>Rerun from issue</span>
        </Button>
      )}
    </section>
  );
}
