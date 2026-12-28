"use client";

import dynamic from "next/dynamic";
import { ChartLoading } from "@/components/ui/chart-loading";

import { Calendar } from "lucide-react";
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
  return (
    <Card className="border-border/80 bg-card shadow-xs">
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-semibold">Hours saved — trend over time</CardTitle>
        <CardDescription className="text-xs">
          Summed per-PR hours saved per week (UTC Monday buckets)
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-4">
        {!hasData ? (
          <div className="flex h-48 flex-col items-center justify-center gap-2 text-muted-foreground">
            <Calendar className="size-8 text-muted-foreground/40" />
            <p className="text-sm">No hours-saved trend yet.</p>
          </div>
        ) : (
          <div className="h-48 w-full" data-testid="roi-trend-chart">
            <Plot trend={trend} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}
