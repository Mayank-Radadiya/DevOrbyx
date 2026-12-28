"use client";

import dynamic from "next/dynamic";
import { ChartLoading } from "@/components/ui/chart-loading";

import type { RepoMetricPoint } from "./types";

const Plot = dynamic(
  () => import("./review-volume-chart-plot").then((module) => module.ReviewVolumeChartPlot),
  {
    loading: ChartLoading,
    ssr: false,
  }
);

interface ReviewVolumeChartProps {
  data: RepoMetricPoint[];
}

/**
 * Task 103 — daily AI PR review volume for a single repository.
 */
export function ReviewVolumeChart({ data }: ReviewVolumeChartProps) {
  return (
    <div className="h-60 w-full" data-testid="chart-review-volume">
      <Plot data={data} />
    </div>
  );
}
