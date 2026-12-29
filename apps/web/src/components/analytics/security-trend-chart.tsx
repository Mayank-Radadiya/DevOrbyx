"use client";

import dynamic from "next/dynamic";
import { ChartLoading } from "@/components/ui/chart-loading";

import type { RepoMetricPoint } from "./types";

const Plot = dynamic(
  () => import("./security-trend-chart-plot").then((module) => module.SecurityTrendChartPlot),
  {
    loading: ChartLoading,
    ssr: false,
  }
);

interface SecurityTrendChartProps {
  data: RepoMetricPoint[];
}

/**
 * Task 103 — guardrail violations vs critical violations over time.
 */
export function SecurityTrendChart({ data }: SecurityTrendChartProps) {
  return (
    <div className="h-60 w-full" data-testid="chart-security-trend">
      <Plot data={data} />
    </div>
  );
}
