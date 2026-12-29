"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { CircleDollarSign, Clock3, GitPullRequest, Info } from "lucide-react";

interface RoiMetricsGridProps {
  totalHoursSaved: number;
  avgCostPerPr: number;
  mergedCount: number;
}

export const ROI_METHODOLOGY_TEXT =
  "Hours saved is calculated by comparing the AI run time against this organization's historical median for issues of the same difficulty.";

/** Task 198 — methodology-based aggregates (sums of per-PR Task 197 rows). */
export function RoiMetricsGrid({
  totalHoursSaved,
  avgCostPerPr,
  mergedCount,
}: RoiMetricsGridProps) {
  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3" data-testid="roi-methodology-metrics">
      <Card className="min-h-40 min-w-0 bg-surface">
        <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            Estimated Dev Hours Saved
          </CardTitle>
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-success">
            <Clock3 className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          <div className="tabular-nums text-2xl font-semibold text-foreground">
            {`${totalHoursSaved} Hours Saved`}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
            <span>Sum of per-PR savings vs difficulty baselines</span>
            <Tooltip content={ROI_METHODOLOGY_TEXT} className="max-w-52 whitespace-normal">
              <Button size="icon-xs" variant="ghost" aria-label="ROI methodology">
                <Info aria-hidden="true" className="size-3.5" />
              </Button>
            </Tooltip>
          </div>
        </CardContent>
      </Card>

      <Card className="min-h-40 min-w-0 bg-surface">
        <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            Avg Cost per Merged PR
          </CardTitle>
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-warning">
            <CircleDollarSign className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          <div className="tabular-nums text-2xl font-semibold text-foreground">
            ${avgCostPerPr.toFixed(4)}
          </div>
          <p className="mt-1 text-xs text-muted-foreground tabular-nums">
            Across {mergedCount} merged AI-assisted PR{mergedCount === 1 ? "" : "s"}
          </p>
        </CardContent>
      </Card>

      <Card className="min-h-40 min-w-0 bg-surface">
        <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">Merged AI PRs</CardTitle>
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-primary">
            <GitPullRequest className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          <div className="tabular-nums text-2xl font-semibold text-foreground">{mergedCount}</div>
          <p className="mt-1 text-xs text-muted-foreground">With per-PR transparency below</p>
        </CardContent>
      </Card>
    </div>
  );
}
