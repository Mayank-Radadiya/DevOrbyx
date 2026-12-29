import { Badge } from "@/components/ui/badge";
import { SpendCapMeter } from "@/components/redesign/spend-cap-meter";
import type { OrgRoiResult } from "@/lib/roi-analytics";
import { MetricStrip } from "./metric-strip";

/** Summarizes execution throughput, estimated time saved, and AI spend. */
export function RoiMetricCards({ roi }: { roi: OrgRoiResult }) {
  const { breakdown, hoursSaved, budget } = roi;

  return (
    <MetricStrip
      testId="roi-metric-cards"
      columns="lg:grid-cols-[1fr_1fr_1.3fr]"
      metrics={[
        {
          label: "Total Runs",
          value: breakdown.total,
          detail: `${breakdown.completed} completed · ${breakdown.testFailed} failed · ${breakdown.budgetPaused} budget-paused`,
        },
        {
          label: "Est. Hours Saved",
          value: `${hoursSaved}h`,
          detail: `${breakdown.completed} successful runs × 2.5h heuristic`,
        },
        {
          label: "Budget Consumed",
          value: `$${budget.spent.toFixed(4)}`,
          status: budget.percentUsed >= 80 ? <Badge variant="error">Near or over cap</Badge> : null,
          detail: (
            <div className="space-y-2">
              <p>{budget.percentUsed.toFixed(1)}% of tier cap used</p>
              <SpendCapMeter spent={budget.spent} cap={budget.cap} label="Monthly tier cap" />
            </div>
          ),
        },
      ]}
    />
  );
}
