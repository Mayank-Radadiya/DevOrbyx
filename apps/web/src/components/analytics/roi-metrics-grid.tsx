import { ChevronDown } from "lucide-react";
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
            <details className="group/roi-methodology">
              <summary className="flex min-h-(--target) w-fit cursor-pointer list-none touch-manipulation items-center gap-1.5 rounded-md px-2 font-medium hover:bg-surface-hover hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
                ROI methodology
                <ChevronDown
                  aria-hidden="true"
                  className="size-4 group-open/roi-methodology:rotate-180"
                />
              </summary>
              <p className="mt-1 max-w-prose text-pretty leading-relaxed">{ROI_METHODOLOGY_TEXT}</p>
            </details>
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
