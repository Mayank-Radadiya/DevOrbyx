import { HelpCircle, Loader2, X } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { parseConflictFiles } from "./run-review-helpers";
import type { RunDetail } from "./run-review-types";
import type { useRunReviewActions } from "./use-run-review-actions";

type InterventionActions = Pick<
  ReturnType<typeof useRunReviewActions>,
  | "busy"
  | "clarificationAnswer"
  | "setClarificationAnswer"
  | "submitClarification"
  | "resumeBudget"
  | "markResolved"
  | "cancelRun"
>;

/** Provides the controls and context for runs requiring intervention. */
export function RunReviewInterventions({
  status,
  run,
  canAnswer,
  canDecide,
  canRerun,
  actions,
}: {
  status: string;
  run: RunDetail;
  canAnswer: boolean;
  canDecide: boolean;
  canRerun: boolean;
  actions: InterventionActions;
}) {
  const {
    busy,
    clarificationAnswer,
    setClarificationAnswer,
    submitClarification,
    resumeBudget,
    markResolved,
    cancelRun,
  } = actions;
  const conflictFiles = parseConflictFiles(run.rejectionReason);

  return (
    <>
      {status === "paused_awaiting_clarification" && (
        <Alert variant="warning" data-testid="clarification-alert">
          <HelpCircle aria-hidden="true" className="size-4" />
          <AlertTitle className="text-base font-semibold">Agent Needs Clarification</AlertTitle>
          <AlertDescription className="mt-2 min-w-0 space-y-4">
            <div className="rounded-lg border border-border bg-background p-3 text-sm font-medium wrap-anywhere text-foreground">
              {run.rejectionReason || "The agent paused execution and requested clarification."}
            </div>
            <div className="space-y-3">
              <Textarea
                value={clarificationAnswer}
                onChange={(e) => setClarificationAnswer(e.target.value)}
                aria-label="Clarification answer"
                placeholder="Provide clarification to resume execution…"
                disabled={!canAnswer || busy !== null}
                rows={3}
                data-testid="clarification-answer-input"
              />
              <div className="flex justify-end">
                <Button
                  onClick={() => void submitClarification()}
                  disabled={!canAnswer || !clarificationAnswer.trim() || busy !== null}
                  data-testid="submit-clarification-btn"
                >
                  {busy === "answer" ? (
                    <>
                      <Loader2
                        aria-hidden="true"
                        className="mr-2 size-4 motion-safe:animate-spin"
                      />
                      Submitting…
                    </>
                  ) : (
                    "Submit Answer & Resume"
                  )}
                </Button>
              </div>
            </div>
          </AlertDescription>
        </Alert>
      )}

      {status === "paused_budget_exceeded" && (
        <Alert variant="destructive">
          <AlertTitle>Run paused — budget cap exceeded</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3 text-foreground">
            <span>Spending hit the configured cap. Resume to continue this run.</span>
            {canDecide && (
              <Button size="sm" onClick={() => void resumeBudget()} disabled={busy !== null}>
                {busy === "resume-budget" ? (
                  <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
                ) : (
                  "Resume budget"
                )}
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}

      {status === "paused_conflict_handoff" && (
        <Alert variant="destructive" data-testid="run-conflict-alert">
          <AlertTitle>Merge conflict — your move</AlertTitle>
          <AlertDescription className="min-w-0 space-y-3 wrap-anywhere text-foreground">
            <span>
              Auto-rebase could not merge the base into {run.branchName}. Resolve locally, then mark
              resolved.
            </span>
            {conflictFiles.length > 0 && (
              <ul className="list-disc pl-4 font-mono text-xs" data-testid="run-conflict-files">
                {conflictFiles.map((f) => (
                  <li key={f}>{f}</li>
                ))}
              </ul>
            )}
            <pre
              role="region"
              tabIndex={0}
              aria-label="Git conflict instructions"
              className="max-w-full overflow-auto rounded-lg border border-border bg-background p-3 font-mono text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {`git fetch origin
git checkout ${run.branchName ?? "<ai-branch>"}
git merge origin/main  # resolve conflicts, then git push`}
            </pre>
            <div className="flex flex-wrap gap-2">
              {canDecide && (
                <Button size="sm" onClick={() => void markResolved()} disabled={busy !== null}>
                  {busy === "resolve-conflict" ? (
                    <Loader2 aria-hidden="true" className="size-4 motion-safe:animate-spin" />
                  ) : (
                    "Mark resolved"
                  )}
                </Button>
              )}
              <Button
                size="sm"
                variant="outline"
                onClick={() => void cancelRun()}
                disabled={busy !== null}
              >
                Cancel run
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}

      {status === "paused_rogue_agent_rollback" && (
        <Alert variant="destructive">
          <AlertTitle>Gate B blocked these changes</AlertTitle>
          <AlertDescription>
            The diff violated repo guardrails and was rolled back automatically.{" "}
            {canRerun
              ? "Use “Rerun from issue” with a narrowed scope, or adjust guardrails before retrying."
              : canDecide
                ? "Review the guardrails before retrying."
                : "Ask a maintainer or owner to narrow the scope or adjust guardrails before retrying."}
          </AlertDescription>
        </Alert>
      )}

      {status === "test_failed" && run.rejectionReason && (
        <Alert variant="destructive">
          <X className="size-4" />
          <AlertTitle>Tests failed</AlertTitle>
          <AlertDescription>
            <pre
              role="region"
              tabIndex={0}
              aria-label="Test failure output"
              className="max-h-64 max-w-full overflow-auto rounded-lg border border-border bg-background p-3 font-mono text-xs text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {run.rejectionReason}
            </pre>
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}
