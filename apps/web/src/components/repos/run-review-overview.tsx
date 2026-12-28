import type { CostEstimate } from "@/lib/cost-estimator";
import { X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { getRunStatusMeta } from "@/lib/runs/status-meta";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { RunDetail } from "./run-review-types";

/** Shows run metadata, cost details and initial plan rejection notices. */
export function RunReviewOverview({
  run,
  autoRejected,
  costEstimate,
  remainingBudget,
}: {
  run: RunDetail;
  autoRejected: boolean;
  costEstimate: CostEstimate | null;
  remainingBudget: number | null;
}) {
  const { label, variant } = getRunStatusMeta(run.status);
  const statusVariant =
    run.status === "completed"
      ? "success"
      : run.status === "awaiting_approval"
        ? "warning"
        : variant;

  return (
    <>
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 wrap-anywhere">
        <Badge variant={statusVariant} className="h-auto max-w-full py-0.5 whitespace-normal">
          {label}
        </Badge>
        {run.modelName && (
          <span className="min-w-0 font-mono text-xs text-muted-foreground">
            model: {run.modelName}
          </span>
        )}
        {run.branchName && (
          <span className="min-w-0 font-mono text-xs text-muted-foreground">
            branch: {run.branchName}
          </span>
        )}
        {run.prUrl && (
          <a
            href={run.prUrl}
            target="_blank"
            rel="noreferrer"
            data-testid="run-pr-link"
            className="rounded-md font-mono text-xs text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            PR#{run.prNumber ?? "?"} ↗
          </a>
        )}
        {run.previewUrl && (
          <a
            href={run.previewUrl}
            target="_blank"
            rel="noreferrer"
            data-testid="run-preview-link"
            className="rounded-md font-mono text-xs text-primary underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Preview: [click to test] ↗
          </a>
        )}
      </div>

      {costEstimate && costEstimate.totalMaxUsd > 0 && (
        <div
          data-testid="run-cost-estimate"
          className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 rounded-xl border border-border bg-surface px-4 py-3 text-xs wrap-anywhere text-muted-foreground tabular-nums"
        >
          <span className="font-medium text-foreground">
            Estimated cost: ${costEstimate.totalMinUsd.toFixed(2)} – $
            {costEstimate.totalMaxUsd.toFixed(2)}
          </span>
          <span className="font-mono">model: {costEstimate.model}</span>
          {run.totalCost && Number(run.totalCost) > 0 && (
            <span data-testid="run-total-cost">
              spent so far: ${Number(run.totalCost).toFixed(4)}
            </span>
          )}
          {remainingBudget != null && (
            <span
              data-testid="run-remaining-budget"
              className={
                costEstimate.totalMaxUsd > remainingBudget ? "font-semibold text-danger" : undefined
              }
            >
              remaining budget: ${remainingBudget.toFixed(2)}
              {costEstimate.totalMaxUsd > remainingBudget && " — estimate exceeds remaining budget"}
            </span>
          )}
        </div>
      )}

      {run.status === "rejected" && run.rejectionReason && (
        <Alert variant="destructive">
          <X className="size-4" />
          <AlertTitle>Plan rejected</AlertTitle>
          <AlertDescription className="wrap-anywhere">{run.rejectionReason}</AlertDescription>
        </Alert>
      )}

      {autoRejected && (run.plan?.gateAViolations?.length ?? 0) > 0 && (
        <Alert variant="destructive">
          <X className="size-4" />
          <AlertTitle>Auto-rejected by Gate A</AlertTitle>
          <AlertDescription className="wrap-anywhere">
            <ul className="list-disc pl-4">
              {run.plan!.gateAViolations!.map((v, i) => (
                <li key={i}>{v.message}</li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}
