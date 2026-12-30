import { Activity, DollarSign, GitPullRequest, ShieldAlert, TrendingUp } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** Metrics that the workspace summary endpoint may return. */
export interface MetricsSummary {
  totalRuns?: number;
  prsOpened?: number;
  spendThisMonth?: number;
  totalPrReviews?: number;
  approvedPrs?: number;
  overallAiApprovalRate?: number;
  totalGuardrailViolations?: number;
  criticalViolations?: number;
}

const metricsGrid = "grid grid-cols-2 gap-3 lg:grid-cols-3 lg:gap-4";
const metricCard = "grid min-h-28 min-w-0 content-between gap-2 p-3 sm:p-4";

/** Reserves a card for each metric while either overview request is pending. */
export function OverviewMetricsSkeleton({
  label = "Loading workspace metrics",
}: {
  label?: string;
}) {
  return (
    <div role="status" data-testid="overview-loading">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className={metricsGrid}>
        {Array.from({ length: 6 }, (_, index) => (
          <Card key={index} variant="outline" className={`${metricCard} bg-panel`}>
            <div className="flex items-center justify-between gap-2">
              <Skeleton className="h-4 w-24 max-w-full bg-border motion-reduce:animate-none" />
              <Skeleton className="size-4 shrink-0 bg-border motion-reduce:animate-none" />
            </div>
            <Skeleton className="h-8 w-16 bg-border motion-reduce:animate-none" />
          </Card>
        ))}
      </div>
    </div>
  );
}

/** Presents the existing workspace metrics as labelled, tabular values. */
export function OrgOverviewMetrics({ summary }: { summary: MetricsSummary }) {
  const stats = [
    {
      label: "Total runs",
      value: summary.totalRuns?.toLocaleString() ?? "—",
      icon: Activity,
      testid: "stat-total-runs",
    },
    {
      label: "PRs opened",
      value: summary.prsOpened?.toLocaleString() ?? "—",
      icon: GitPullRequest,
      testid: "stat-prs-opened",
    },
    {
      label: "Spend this month",
      value: summary.spendThisMonth === undefined ? "—" : `$${summary.spendThisMonth.toFixed(4)}`,
      icon: DollarSign,
      testid: "stat-spend-month",
    },
    {
      label: "PR reviews (30d)",
      value: summary.totalPrReviews ?? "—",
      icon: GitPullRequest,
      testid: "stat-total-reviews",
    },
    {
      label: "AI approval rate",
      value:
        summary.overallAiApprovalRate === undefined ? "—" : `${summary.overallAiApprovalRate}%`,
      icon: TrendingUp,
      testid: "stat-approval-rate",
    },
    {
      label: "Critical violations",
      value: summary.criticalViolations ?? "—",
      icon: ShieldAlert,
      testid: "stat-critical-violations",
    },
  ];

  return (
    <dl aria-label="Workspace metrics" className={metricsGrid} data-testid="overview-stats">
      {stats.map(({ label, value, icon: Icon, testid }) => (
        <Card key={testid} variant="outline" className={`${metricCard} bg-panel`}>
          <dt className="flex min-w-0 items-start justify-between gap-2 text-sm font-medium wrap-anywhere text-muted-foreground">
            {label}
            <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          </dt>
          <dd
            className="text-2xl leading-8 font-semibold tracking-tight wrap-anywhere tabular-nums"
            data-testid={testid}
          >
            {value}
          </dd>
        </Card>
      ))}
    </dl>
  );
}
