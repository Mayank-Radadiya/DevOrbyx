import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { RunDetail } from "./run-review-types";

/** Displays the proposed steps, testing strategy and plan estimates. */
export function RunReviewPlan({ plan }: Pick<RunDetail, "plan">) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Work Plan</CardTitle>
        <CardDescription>{plan?.summary || "No plan generated yet."}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ol className="space-y-2">
          {(plan?.steps ?? []).map((step, i) => (
            <li key={step.id ?? i} className="rounded-lg border border-border/60 p-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-medium text-sm text-foreground">
                    {i + 1}. {step.description}
                  </p>
                  {step.files && step.files.length > 0 && (
                    <p className="mt-1 text-muted-foreground font-mono text-xs">
                      {step.files.join(", ")}
                    </p>
                  )}
                </div>
                {/* Task 71: per-step estimate from the generated plan. */}
                {typeof step.estimatedLines === "number" && (
                  <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-muted-foreground text-[10px]">
                    ~{step.estimatedLines} lines
                  </span>
                )}
              </div>
            </li>
          ))}
        </ol>

        {plan?.testingStrategy && (
          <div className="rounded-lg bg-muted/50 p-3">
            <p className="font-medium text-xs text-muted-foreground uppercase tracking-wide">
              Testing Strategy
            </p>
            <p className="mt-1 text-sm text-foreground">{plan.testingStrategy}</p>
          </div>
        )}

        <div className="flex flex-wrap gap-4 text-muted-foreground text-xs">
          <span>~{plan?.estimatedTotalFiles ?? 0} files</span>
          <span>~{plan?.estimatedTotalLines ?? 0} lines</span>
          {typeof plan?.confidence === "number" && (
            <span>confidence {(plan.confidence * 100).toFixed(0)}%</span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
