import { OrgOverviewFrame, OrgOverviewHeading } from "./org-overview-frame";
import { OverviewMetricsSkeleton } from "./org-overview-metrics";

/** Reserves the workspace triage sections and the six legacy metrics. */
export function OrgOverviewLoading() {
  return (
    <OrgOverviewFrame>
      <OrgOverviewHeading />
      <div className="grid gap-6" aria-hidden="true">
        <div className="grid gap-2">
          <div className="h-4 w-36 rounded-sm bg-surface" />
          <div className="grid rounded-xl border border-hairline bg-panel lg:grid-cols-[42fr_58fr]">
            <div className="grid content-start gap-2 border-b border-hairline p-2 lg:border-e lg:border-b-0">
              <div className="h-14 rounded-lg bg-tint-accent" />
              <div className="h-14 rounded-lg bg-surface" />
            </div>
            <div className="min-h-32 rounded-b-xl bg-evidence-surface lg:rounded-s-none lg:rounded-e-xl" />
          </div>
        </div>
        {[1, 2, 3, 4].map((section) => (
          <div key={section} className="grid gap-2">
            <div className="h-4 w-32 rounded-sm bg-surface" />
            <div className="h-16 rounded-xl border border-hairline bg-panel" />
          </div>
        ))}
      </div>
      <OverviewMetricsSkeleton label="Loading workspace overview" />
    </OrgOverviewFrame>
  );
}
