"use client";

import dynamic from "next/dynamic";
import { ChartLoading } from "@/components/ui/chart-loading";
const Plot = dynamic(
  () => import("./cost-series-chart-plot").then((module) => module.CostSeriesChartPlot),
  {
    loading: ChartLoading,
    ssr: false,
  }
);

export interface CostSeriesPoint {
  day: string;
  total: number;
}

/** Task 110 — daily LLM spend series rendered with recharts. */
export function CostSeriesChart({ data }: { data: CostSeriesPoint[] }) {
  return (
    <div className="h-48 w-full" data-testid="cost-series">
      <Plot data={data} />
    </div>
  );
}
