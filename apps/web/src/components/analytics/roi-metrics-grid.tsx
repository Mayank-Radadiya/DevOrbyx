import { Button } from "@/components/ui/button";
import { Tooltip } from "@/components/ui/tooltip";
import { Info } from "lucide-react";
import { MetricStrip } from "./metric-strip";

interface RoiMetricsGridProps {
  totalHoursSaved: number;
  avgCostPerPr: number;
  mergedCount: number;
}

export const ROI_METHODOLOGY_TEXT =
  "Hours saved is calculated by comparing the AI run time against this organization's historical median for issues of the same difficulty.";

/** Presents totals calculated from the per-PR comparison rows. */
export function RoiMetricsGrid({ totalHoursSaved, avgCostPerPr, mergedCount }: RoiMetricsGridProps) {
  return (
    <MetricStrip
      testId="roi-methodology-metrics"
      columns="lg:grid-cols-3"
      metrics={[
        {
          label: "Estimated Dev Hours Saved",
          value: `${totalHoursSaved} Hours Saved`,
          detail: (
            <div className="flex flex-wrap items-center gap-1">
              <span>Sum of per-PR savings vs difficulty baselines</span>
              <Tooltip content={ROI_METHODOLOGY_TEXT} className="max-w-52 whitespace-normal">
                <Button size="icon-xs" variant="ghost" aria-label="ROI methodology">
                  <Info aria-hidden="true" className="size-3.5" />
                </Button>
              </Tooltip>
            </div>
          ),
        },
        {
          label: "Avg Cost per Merged PR",
          value: `$${avgCostPerPr.toFixed(4)}`,
          detail: `Across ${mergedCount} merged AI-assisted PR${mergedCount === 1 ? "" : "s"}`,
        },
        {
          label: "Merged AI PRs",
          value: mergedCount,
        },
      ]}
    />
  );
}
