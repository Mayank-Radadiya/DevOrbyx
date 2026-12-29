import { EmptyState } from "@/components/ui/empty-state";
import type { OrgRoiResult } from "@/lib/roi-analytics";
import type { RoiPrBreakdown } from "@/lib/roi/queries";
import { RoiMetricCards } from "./roi-metric-cards";
import { RoiMetricsGrid } from "./roi-metrics-grid";
import { RoiRunsChart } from "./roi-runs-chart";
import { RoiTrendChart } from "./roi-trend-chart";
import { UnderlyingDataTable } from "./underlying-data-table";
import { RoiFailuresTable } from "./roi-failures-table";

/** Separates execution results from the estimated savings that require a historical baseline. */
export function RoiDashboardView({
  roi,
  prBreakdown,
  orgSlug,
}: {
  roi: OrgRoiResult;
  prBreakdown: RoiPrBreakdown;
  orgSlug: string;
}) {
  if (roi.isEmpty) {
    return (
      <EmptyState
        className="rounded-xl border border-hairline bg-panel py-12"
        data-testid="roi-empty-state"
        title="No executions yet"
        description="ROI metrics will appear here once this organization runs its first AI execution."
      />
    );
  }

  return (
    <div className="min-w-0 space-y-8" data-testid="roi-dashboard">
      <section className="min-w-0 space-y-4" aria-labelledby="roi-execution-title">
        <h2 id="roi-execution-title" className="text-section font-medium tracking-tight text-text">Execution results</h2>
        <RoiMetricCards roi={roi} />
        <RoiRunsChart trend={roi.trend} />
      </section>
      <section className="min-w-0 space-y-4 border-t border-hairline pt-6" aria-labelledby="roi-comparison-title">
        <h2 id="roi-comparison-title" className="text-section font-medium tracking-tight text-text">Savings by pull request</h2>
        {prBreakdown.hasSufficientData ? (
          <div className="min-w-0 space-y-4" data-testid="roi-methodology-section">
            <RoiMetricsGrid
              totalHoursSaved={prBreakdown.totalHoursSaved}
              avgCostPerPr={prBreakdown.avgCostPerPr}
              mergedCount={prBreakdown.rows.length}
            />
            <RoiTrendChart trend={prBreakdown.weeklyTrend} />
            <UnderlyingDataTable rows={prBreakdown.rows} />
          </div>
        ) : (
          <EmptyState
            className="rounded-xl border border-hairline bg-panel"
            data-testid="roi-gathering-data"
            heading="h3"
            title="Gathering data"
            description="Per-PR savings need more merged AI-assisted pull requests and historical baselines for the same difficulty."
          />
        )}
      </section>
      <RoiFailuresTable failures={roi.recentFailures} orgSlug={orgSlug} />
    </div>
  );
}
