"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-3" data-testid="roi-methodology-metrics">
      <Card className="border-border/80 bg-card shadow-xs">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            Estimated Dev Hours Saved
          </CardTitle>
          <div className="flex size-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-500">
            <Clock3 className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          <div className="font-mono text-2xl font-bold text-foreground">
            {`${totalHoursSaved} Hours Saved`}
          </div>
          <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground">
            <span>Sum of per-PR savings vs difficulty baselines</span>
            <Tooltip content={ROI_METHODOLOGY_TEXT}>
              <Info className="size-3.5 shrink-0 cursor-help" aria-label="Methodology info" />
            </Tooltip>
          </p>
        </CardContent>
      </Card>

      <Card className="border-border/80 bg-card shadow-xs">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            Avg Cost per Merged PR
          </CardTitle>
          <div className="flex size-8 items-center justify-center rounded-lg bg-amber-500/10 text-amber-500">
            <CircleDollarSign className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          <div className="font-mono text-2xl font-bold text-foreground">
            ${avgCostPerPr.toFixed(4)}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Across {mergedCount} merged AI-assisted PR{mergedCount === 1 ? "" : "s"}
          </p>
        </CardContent>
      </Card>

      <Card className="border-border/80 bg-card shadow-xs">
        <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">Merged AI PRs</CardTitle>
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <GitPullRequest className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          <div className="font-mono text-2xl font-bold text-foreground">{mergedCount}</div>
          <p className="mt-1 text-xs text-muted-foreground">With per-PR transparency below</p>
        </CardContent>
      </Card>
    </div>
  );
}
