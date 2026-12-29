import { X } from "lucide-react";
import { SpendCapMeter } from "@/components/redesign/spend-cap-meter";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { RunDetail, RunReviewViewProps } from "./run-review-types";

/** Shows run estimates and actual cost beside the existing workspace cap. */
export function RunReviewSpend({
  run,
  costEstimate,
  remainingBudget,
  monthlySpend,
}: Pick<RunReviewViewProps, "costEstimate" | "remainingBudget" | "monthlySpend"> & {
  run: RunDetail;
}) {
  const hasEstimate = costEstimate && costEstimate.totalMaxUsd > 0;
  const overEstimate =
    hasEstimate && remainingBudget != null && costEstimate.totalMaxUsd > remainingBudget;
  return (
    <section
      aria-label="Cost"
      className="grid min-w-0 gap-3 rounded-xl border border-hairline bg-panel p-4"
    >
      <h2 className="text-section font-medium tracking-tight">Cost</h2>
      <dl className="grid gap-2 text-caption tabular-nums wrap-anywhere">
        {hasEstimate && (
          <div data-testid="run-cost-estimate">
            <div className="flex flex-wrap justify-between gap-x-2">
              <dt className="text-text-muted">Estimated cost:</dt>
              <dd>
                ${costEstimate.totalMinUsd.toFixed(2)} – ${costEstimate.totalMaxUsd.toFixed(2)}
              </dd>
            </div>
            <dd className="text-text-muted">Model {costEstimate.model}</dd>
          </div>
        )}
        <div className="flex flex-wrap justify-between gap-x-2">
          <dt className="text-text-muted">Run spend</dt>
          <dd data-testid="run-total-cost">
            {run.totalCost == null ? "Unavailable" : `$${Number(run.totalCost).toFixed(4)}`}
          </dd>
        </div>
        {!monthlySpend && remainingBudget != null && (
          <div className="flex flex-wrap justify-between gap-x-2">
            <dt className="text-text-muted">Remaining budget</dt>
            <dd data-testid="run-remaining-budget">${remainingBudget.toFixed(2)}</dd>
          </div>
        )}
      </dl>
      {monthlySpend && (
        <SpendCapMeter
          className="border-t border-hairline pt-3"
          label="Workspace monthly cap"
          {...monthlySpend}
        />
      )}
      {overEstimate && (
        <p className="text-caption text-danger">Estimate exceeds remaining budget.</p>
      )}
    </section>
  );
}

/** Keeps rejection reasons visible for manual and automatic rejections. */
export function RunReviewRejection({
  run,
  autoRejected,
}: {
  run: RunDetail;
  autoRejected: boolean;
}) {
  const violations = run.plan?.gateAViolations ?? [];
  return (
    <>
      {run.status === "rejected" && run.rejectionReason && (
        <Alert variant="destructive">
          <X aria-hidden="true" className="size-4" />
          <AlertTitle>Plan rejected</AlertTitle>
          <AlertDescription className="wrap-anywhere">{run.rejectionReason}</AlertDescription>
        </Alert>
      )}
      {autoRejected && violations.length > 0 && (
        <Alert variant="destructive">
          <X aria-hidden="true" className="size-4" />
          <AlertTitle>Auto-rejected by Gate A</AlertTitle>
          <AlertDescription className="wrap-anywhere">
            <ul className="list-disc ps-4">
              {violations.map((violation, index) => (
                <li key={index}>{violation.message}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}
