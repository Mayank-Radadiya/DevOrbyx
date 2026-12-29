"use client";

import dynamic from "next/dynamic";
import { useMemo } from "react";
import { GitPullRequest } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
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
      <Card className="min-w-0 bg-surface" data-testid="chart-size-vs-review">
        <CardHeader className="gap-2 px-4 pb-2 pt-4 sm:px-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-primary">
                <GitPullRequest className="size-4" />
              </div>
              <div>
                <CardTitle role="heading" aria-level={2} className="text-base leading-snug">
                  PR Size vs Review Time
                </CardTitle>
                <CardDescription className="text-xs">
                  Each point represents a reviewed pull request.
                </CardDescription>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <span className="size-2.5 rounded-full bg-primary" />
                <span>PRs</span>
              </span>
              <span className="flex items-center gap-1 text-xs text-muted-foreground">
                <span className="size-2 rotate-45 rounded-xs bg-danger" />
                <span>Reverts</span>
              </span>
            </div>
          </div>
        </CardHeader>
        <CardContent className="px-4 pt-4 sm:px-6 [&_[data-slot=skeleton]]:bg-border">
          {isLoading ? (
            <div className="h-70 pb-6">
              <ChartLoading />
            </div>
          ) : !hasData ? (
            <EmptyState
              heading="h3"
              className="h-70 justify-center"
              title="No reviewed PRs found in this date range."
            />
          ) : (
            <figure className="min-w-0 [&_.recharts-surface]:focus-visible:outline-2 [&_.recharts-surface]:focus-visible:outline-ring">
              <div className="h-64 w-full min-w-0">
                <QualityChartPlot scatter={scatter} />
              </div>
              <figcaption className="mt-2 text-xs tabular-nums text-muted-foreground">
                {scatter.length} reviewed PRs shown, including{" "}
                {scatter.filter((point) => point.isRevert).length} reverts.
                {outlierCount > 0 && (
                  <p className="mt-1">
                    {outlierCount} PR{outlierCount === 1 ? "" : "s"} over{" "}
                    {OUTLIER_PR_SIZE_THRESHOLD_LINES.toLocaleString()} lines shown for context but
                    excluded from the size average.
                  </p>
                )}
              </figcaption>
            </figure>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
