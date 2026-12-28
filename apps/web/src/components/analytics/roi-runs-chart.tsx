"use client";

import dynamic from "next/dynamic";
import { ChartLoading } from "@/components/ui/chart-loading";

import { Calendar } from "lucide-react";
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
  return (
    <Card className="border-border/80 bg-card shadow-xs">
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-semibold">Runs — last 30 days</CardTitle>
        <CardDescription className="text-xs">
          Daily completed runs vs failures (test failures + budget pauses)
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-4">
        {trend.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center gap-2 text-muted-foreground">
            <Calendar className="size-8 text-muted-foreground/40" />
            <p className="text-sm">No runs in this time range.</p>
          </div>
        ) : (
          <div className="h-48 w-full" data-testid="roi-runs-chart">
            <Plot trend={trend} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
