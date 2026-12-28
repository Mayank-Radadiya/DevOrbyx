import type { CostEstimate } from "@/lib/cost-estimator";
import { X } from "lucide-react";
import { RunStatusBadge } from "@/components/runs/run-status-badge";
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
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <RunStatusBadge status={run.status} />
        {run.modelName && (
          <span className="text-muted-foreground text-xs font-mono">model: {run.modelName}</span>
        )}
        {run.branchName && (
          <span className="text-muted-foreground text-xs font-mono">branch: {run.branchName}</span>
        )}
        {run.prUrl && (
          <a
            href={run.prUrl}
            target="_blank"
            rel="noreferrer"
            data-testid="run-pr-link"
            className="text-xs font-mono text-primary underline-offset-2 hover:underline"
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
            className="text-xs font-mono text-primary underline-offset-2 hover:underline"
          >
            Preview: [click to test] ↗
          </a>
        )}
      </div>

      {costEstimate && costEstimate.totalMaxUsd > 0 && (
        <div
          data-testid="run-cost-estimate"
          className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-border/60 bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
        >
          <span className="font-mono">
            Estimated cost: ${costEstimate.totalMinUsd.toFixed(2)} – $
            {costEstimate.totalMaxUsd.toFixed(2)}
          </span>
          <span className="font-mono">model: {costEstimate.model}</span>
          {run.totalCost && Number(run.totalCost) > 0 && (
            <span className="font-mono" data-testid="run-total-cost">
              spent so far: ${Number(run.totalCost).toFixed(4)}
            </span>
          )}
          {remainingBudget != null && (
            <span
              data-testid="run-remaining-budget"
              className={
                costEstimate.totalMaxUsd > remainingBudget
                  ? "font-mono font-semibold text-destructive"
                  : "font-mono"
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
          <AlertDescription>{run.rejectionReason}</AlertDescription>
        </Alert>
      )}

      {autoRejected && (run.plan?.gateAViolations?.length ?? 0) > 0 && (
        <Alert variant="destructive">
          <X className="size-4" />
          <AlertTitle>Auto-rejected by Gate A</AlertTitle>
          <AlertDescription>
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
