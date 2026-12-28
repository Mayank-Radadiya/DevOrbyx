"use client";

import dynamic from "next/dynamic";
import { useMemo } from "react";
import { GitPullRequest } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { QualityScatterPoint } from "@/lib/quality";
import { ChartLoading } from "@/components/ui/chart-loading";

const QualityChartPlot = dynamic(
  () => import("./quality-chart-plot").then((module) => module.QualityChartPlot),
  {
    loading: ChartLoading,
    ssr: false,
  }
);

export interface QualityChartsProps {
  scatter?: QualityScatterPoint[];
  isLoading?: boolean;
}

const OUTLIER_PR_SIZE_THRESHOLD_LINES = 2000;

/** Displays review quality data with loading and empty states. */
export function QualityCharts({ scatter = [], isLoading = false }: QualityChartsProps) {
  const hasData = scatter.length > 0;

  const outlierCount = useMemo(
    () => scatter.filter((p) => p.sizeLines > OUTLIER_PR_SIZE_THRESHOLD_LINES).length,
    [scatter]
  );

  return (
    <div className="space-y-6" data-testid="quality-charts">
      <Card className="border-border/80 bg-card shadow-xs" data-testid="chart-size-vs-review">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex size-8 items-center justify-center rounded-lg bg-blue-500/10 text-blue-500">
                <GitPullRequest className="size-4" />
              </div>
              <div>
                <CardTitle className="text-base font-semibold">PR Size vs Review Time</CardTitle>
                <CardDescription className="text-xs">
                  Each point is one reviewed PR — bigger PRs should take longer to review
                </CardDescription>
              </div>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <span className="size-2.5 rounded-full bg-blue-500" />
                <span>PRs</span>
              </span>
              <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <span className="size-2.5 rounded-full bg-red-500" />
                <span>Reverts</span>
              </span>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          {isLoading ? (
            <div className="h-64 w-full animate-pulse rounded-lg bg-muted/40" />
          ) : !hasData ? (
            <div className="flex h-64 flex-col items-center justify-center gap-2 text-muted-foreground">
              <GitPullRequest className="size-8 opacity-40" />
              <p className="text-xs">No reviewed PRs found in this date range.</p>
            </div>
          ) : (
            <div className="h-64 w-full">
              <QualityChartPlot scatter={scatter} />
              {outlierCount > 0 && (
                <p className="mt-1 text-center text-[11px] text-muted-foreground">
                  {outlierCount} PR{outlierCount === 1 ? "" : "s"} over{" "}
                  {OUTLIER_PR_SIZE_THRESHOLD_LINES.toLocaleString()} lines shown for context but
                  excluded from the size average.
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
