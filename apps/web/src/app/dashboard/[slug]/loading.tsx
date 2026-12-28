import { OrgOverviewFrame } from "@/components/dashboard/org-overview-frame";
import { OverviewMetricsSkeleton } from "@/components/dashboard/org-overview-metrics";

/** Keeps the workspace header and metric grid in place while the route loads. */
export default function OrgDashboardLoading() {
  return (
    <OrgOverviewFrame>
      <OverviewMetricsSkeleton label="Loading workspace overview" />
    </OrgOverviewFrame>
  );
}
