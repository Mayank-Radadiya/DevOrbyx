"use client";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Clock3, Coins, Rocket } from "lucide-react";
import type { OrgRoiResult } from "@/lib/roi-analytics";

interface RoiMetricCardsProps {
  roi: OrgRoiResult;
}

/**
 * Task 173 — top-level ROI KPI cards: throughput, hours saved, budget burn-down.
 */
export function RoiMetricCards({ roi }: RoiMetricCardsProps) {
  const { breakdown, hoursSaved, budget } = roi;
  const warn = budget.percentUsed >= 80;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3" data-testid="roi-metric-cards">
      <Card className="min-h-40 min-w-0 bg-surface">
        <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">Total Runs</CardTitle>
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-primary">
            <Rocket className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          <div className="tabular-nums text-2xl font-semibold text-foreground">
            {breakdown.total}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {breakdown.completed} completed · {breakdown.testFailed} failed ·{" "}
            {breakdown.budgetPaused} budget-paused
          </p>
        </CardContent>
      </Card>

      <Card className="min-h-40 min-w-0 bg-surface">
        <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            Est. Hours Saved
          </CardTitle>
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-success">
            <Clock3 className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          <div className="tabular-nums text-2xl font-semibold text-foreground">{hoursSaved}h</div>
          <p className="mt-1 text-xs text-muted-foreground">
            {breakdown.completed} successful runs × 2.5h heuristic
          </p>
        </CardContent>
      </Card>

      <Card className="min-h-40 min-w-0 bg-surface">
        <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0 pb-2">
          <CardTitle className="text-sm font-medium text-muted-foreground">
            Budget Consumed
          </CardTitle>
          <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-warning">
            <Coins className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          <div
            className={`tabular-nums text-2xl font-semibold ${warn ? "text-destructive" : "text-foreground"}`}
          >
            ${budget.spent.toFixed(4)}
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            of ${budget.cap.toFixed(2)} tier cap · {budget.percentUsed.toFixed(1)}% used
          </p>
          <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-muted">
            <div
              className={`h-full rounded-full ${warn ? "bg-destructive" : "bg-success"}`}
              style={{ width: `${Math.max(Math.min(budget.percentUsed, 100), 1)}%` }}
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
