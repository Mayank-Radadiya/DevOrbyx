import { formatMinutesHuman } from "./dora-kpis";
import { MetricStrip } from "./metric-strip";
import type { QualityMetricsSummary } from "@/lib/quality";

export interface QualityKpisProps {
  summary?: QualityMetricsSummary;
  isLoading?: boolean;
}

/** Compares PR size, review time, and churn in the selected period. */
export function QualityKpis({ summary, isLoading = false }: QualityKpisProps) {
  const loading = isLoading || !summary;
  const hasData = (summary?.totalPRs ?? 0) > 0;
  const reviewTime = summary?.avgReviewTimeMinutes;

  return (
    <MetricStrip
      testId={loading ? "quality-kpis-loading" : "quality-kpis"}
      columns="sm:grid-cols-2 xl:grid-cols-5"
      loading={loading}
      metrics={[
        {
          label: "Merged PRs",
          testId: "kpi-total-prs",
          value: summary?.totalPRs.toLocaleString("en-US"),
          detail: hasData ? "In the selected date range" : "No merged PRs in this date range",
        },
        {
          label: "Avg PR Size",
          testId: "kpi-avg-pr-size",
          value: `${summary?.avgPrSizeLines.toLocaleString("en-US")} lines`,
          detail: "Excludes outliers over 2,000 lines",
        },
        {
          label: "Median PR Size",
          testId: "kpi-median-pr-size",
          value: `${summary?.medianPrSizeLines.toLocaleString("en-US")} lines`,
          detail: "Midpoint across all merged PRs",
        },
        {
          label: "Avg Review Time",
          testId: "kpi-avg-review-time",
          value: reviewTime == null ? "—" : formatMinutesHuman(reviewTime),
          detail: "Excludes self-merged PRs without reviews",
        },
        {
          label: "Churn Rate",
          testId: "kpi-churn-rate",
          value: `${summary?.churnRatePercent.toFixed(1)}%`,
          detail: "Share of merged PRs that were reverts",
        },
      ]}
    />
  );
}
