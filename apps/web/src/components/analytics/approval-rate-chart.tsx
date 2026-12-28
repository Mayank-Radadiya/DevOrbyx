"use client";

import dynamic from "next/dynamic";
import { ChartLoading } from "@/components/ui/chart-loading";

import type { RepoMetricPoint } from "./types";

const Plot = dynamic(
  () => import("./approval-rate-chart-plot").then((module) => module.ApprovalRateChartPlot),
  {
    loading: ChartLoading,
    ssr: false,
  }
);

interface ApprovalRateChartProps {
  data: RepoMetricPoint[];
}

/**
 * Task 103 — daily AI approval rate trend for a single repository.
 */
export function ApprovalRateChart({ data }: ApprovalRateChartProps) {
  return (
    <div className="h-60 w-full" data-testid="chart-approval-rate">
      <Plot data={data} />
    </div>
  );
}
