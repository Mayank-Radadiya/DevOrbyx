import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import type { RunDetail } from "./run-review-types";

/** Displays the proposed steps, testing strategy and plan estimates. */
export function RunReviewPlan({ plan }: Pick<RunDetail, "plan">) {
  return (
    <Card>
      <CardHeader className="p-4 sm:p-6">
        <h2 className="text-xl font-semibold text-foreground">Work Plan</h2>
        {plan?.summary && (
          <CardDescription className="max-w-prose wrap-anywhere">{plan.summary}</CardDescription>
        )}
      </CardHeader>
      <CardContent className="space-y-4 px-4 pb-4 sm:px-6 sm:pb-6">
        {!plan ? (
          <EmptyState
            heading="h3"
            className="rounded-lg bg-surface"
            title="No plan generated yet."
            description="The proposed steps will appear here when the agent generates a plan."
          />
        ) : (
          <>
            <ol role="list" className="divide-y divide-border">
              {(plan.steps ?? []).map((step, i) => (
                <li key={step.id ?? i} className="flex flex-wrap items-start gap-x-3 gap-y-1 py-3">
                  <div className="min-w-0 flex-[1_1_12rem] wrap-anywhere">
                    <p className="text-sm font-medium text-foreground">
                      {i + 1}. {step.description}
                    </p>
                    {step.files && step.files.length > 0 && (
                      <p className="mt-1 font-mono text-xs text-muted-foreground">
                        {step.files.join(", ")}
                      </p>
                    )}
                  </div>
                  {typeof step.estimatedLines === "number" && (
                    <Badge variant="outline" className="tabular-nums">
                      ~{step.estimatedLines} lines
                    </Badge>
                  )}
                </li>
              ))}
            </ol>

            {plan.testingStrategy && (
              <div className="rounded-lg border border-border bg-background p-3 wrap-anywhere">
                <h3 className="text-sm font-medium text-foreground">Testing Strategy</h3>
                <p className="mt-1 max-w-prose text-sm text-muted-foreground">
                  {plan.testingStrategy}
                </p>
              </div>
            )}

            {(typeof plan.estimatedTotalFiles === "number" ||
              typeof plan.estimatedTotalLines === "number" ||
              typeof plan.confidence === "number") && (
              <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-muted-foreground tabular-nums">
                {typeof plan.estimatedTotalFiles === "number" && (
                  <span>~{plan.estimatedTotalFiles} files</span>
                )}
                {typeof plan.estimatedTotalLines === "number" && (
                  <span>~{plan.estimatedTotalLines} lines</span>
                )}
                {typeof plan.confidence === "number" && (
                  <span>confidence {(plan.confidence * 100).toFixed(0)}%</span>
                )}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
