"use client";

import dynamic from "next/dynamic";
import { ChartLoading } from "@/components/ui/chart-loading";

import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { RoiTrendPoint } from "@/lib/roi-analytics";

const Plot = dynamic(
  () => import("./roi-runs-chart-plot").then((module) => module.RoiRunsChartPlot),
  {
    loading: ChartLoading,
    ssr: false,
  }
);

interface RoiRunsChartProps {
  trend: RoiTrendPoint[];
}

/** Task 173 — daily runs over trailing window, completed vs failed, UTC buckets. */
export function RoiRunsChart({ trend }: RoiRunsChartProps) {
  const latest = trend.at(-1);
  return (
    <Card variant="outline" className="min-w-0">
      <CardHeader className="gap-2 px-4 pb-2 pt-4 sm:px-6">
        <CardTitle role="heading" aria-level={2} className="text-section leading-snug">
          Runs — last 30 days
        </CardTitle>
        <CardDescription className="text-caption">
          Daily completed runs vs failures (test failures + budget pauses)
        </CardDescription>
      </CardHeader>
      <CardContent className="px-4 pt-4 sm:px-6">
        {!latest ? (
          <EmptyState
            heading="h3"
            className="h-54 justify-center"
            title="No runs in this time range."
          />
        ) : (
          <figure
            className="min-w-0 [&_.recharts-surface]:focus-visible:outline-2 [&_.recharts-surface]:focus-visible:outline-ring"
            data-testid="roi-runs-chart"
          >
            <div className="h-48 w-full min-w-0">
              <Plot trend={trend} />
            </div>
            <figcaption className="mt-2 text-caption tabular-nums text-text-muted">
              <>
                {latest.date} UTC · {latest.completed} completed · {latest.failed} failed
              </>
            </figcaption>
          </figure>
        )}
      </CardContent>
    </Card>
  );
}
