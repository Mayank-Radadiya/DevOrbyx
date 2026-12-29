"use client";

import dynamic from "next/dynamic";
import { ChartLoading } from "@/components/ui/chart-loading";

import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { RoiWeeklyPoint } from "@/lib/roi/queries";

const Plot = dynamic(
  () => import("./roi-trend-chart-plot").then((module) => module.RoiTrendChartPlot),
  {
    loading: ChartLoading,
    ssr: false,
  }
);

interface RoiTrendChartProps {
  trend: RoiWeeklyPoint[];
}

/** Task 198 — weekly summed hours saved (methodology-based, not run counts). */
export function RoiTrendChart({ trend }: RoiTrendChartProps) {
  const hasData = trend.some((p) => p.hoursSaved > 0);
  const latest = trend.at(-1);
  return (
    <Card className="min-w-0 bg-surface">
      <CardHeader className="gap-2 px-4 pb-2 pt-4 sm:px-6">
        <CardTitle role="heading" aria-level={2} className="text-base leading-snug">
          Hours saved — trend over time
        </CardTitle>
        <CardDescription className="text-xs">
          Summed per-PR hours saved per week (UTC Monday buckets)
        </CardDescription>
      </CardHeader>
      <CardContent className="px-4 pt-4 sm:px-6 [&_[data-slot=skeleton]]:bg-border">
        {!hasData || !latest ? (
          <EmptyState
            heading="h3"
            className="h-54 justify-center"
            title="No hours-saved trend yet."
          />
        ) : (
          <figure
            className="min-w-0 [&_.recharts-surface]:focus-visible:outline-2 [&_.recharts-surface]:focus-visible:outline-ring"
            data-testid="roi-trend-chart"
          >
            <div className="h-48 w-full min-w-0">
              <Plot trend={trend} />
            </div>
            <figcaption className="mt-2 text-xs tabular-nums text-muted-foreground">
              <>
                Week of {latest.week} · {latest.hoursSaved} hours saved across {latest.count} PRs
              </>
            </figcaption>
          </figure>
        )}
      </CardContent>
    </Card>
  );
}
