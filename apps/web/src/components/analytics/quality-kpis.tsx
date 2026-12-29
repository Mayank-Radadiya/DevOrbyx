"use client";

import { FileDiff, GitPullRequest, Timer, Undo2 } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { formatMinutesHuman } from "./dora-kpis";
import type { QualityMetricsSummary } from "@/lib/quality";

export interface QualityKpisProps {
  summary?: QualityMetricsSummary;
  isLoading?: boolean;
}

interface KpiCardProps {
  testId: string;
  title: string;
  value: string;
  footnote: string;
  icon: React.ReactNode;
  iconClasses: string;
}

function KpiCard({ title, value, footnote, icon, iconClasses, testId }: KpiCardProps) {
  return (
    <Card className="min-h-32 min-w-0 bg-surface" data-testid={testId}>
      <CardContent className="p-5">
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1.5">
            <p className="text-xs font-medium tracking-wider text-muted-foreground">{title}</p>
            <p className="text-2xl font-semibold text-foreground">{value}</p>
          </div>
          <div
            className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${iconClasses}`}
          >
            {icon}
          </div>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{footnote}</p>
      </CardContent>
    </Card>
  );
}

/** Renders the KPI values and reserves space during refresh. */
export function QualityKpis({ summary, isLoading = false }: QualityKpisProps) {
  if (isLoading || !summary) {
    return (
      <div
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5"
        data-testid="quality-kpis-loading"
      >
        {[0, 1, 2, 3].map((i) => (
          <Card key={i} className="min-h-32 min-w-0 bg-surface">
            <CardContent className="p-5">
              <div className="h-16 w-full motion-safe:animate-pulse rounded-lg bg-border" />
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  const hasData = summary.totalPRs > 0;

  return (
    <div
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5"
      data-testid="quality-kpis"
    >
      <KpiCard
        testId="kpi-total-prs"
        title="Merged PRs"
        value={String(summary.totalPRs)}
        footnote={hasData ? "In the selected date range" : "No merged PRs in this date range"}
        icon={<GitPullRequest className="size-4" />}
        iconClasses="bg-background text-primary"
      />
      <KpiCard
        testId="kpi-avg-pr-size"
        title="Avg PR Size"
        value={`${summary.avgPrSizeLines.toLocaleString()} lines`}
        footnote="Excludes outliers over 2,000 lines"
        icon={<FileDiff className="size-4" />}
        iconClasses="bg-background text-success"
      />
      <KpiCard
        testId="kpi-median-pr-size"
        title="Median PR Size"
        value={`${summary.medianPrSizeLines.toLocaleString()} lines`}
        footnote="Midpoint across all merged PRs"
        icon={<FileDiff className="size-4" />}
        iconClasses="bg-background text-primary"
      />
      <KpiCard
        testId="kpi-avg-review-time"
        title="Avg Review Time"
        value={
          summary.avgReviewTimeMinutes !== null
            ? formatMinutesHuman(summary.avgReviewTimeMinutes)
            : "—"
        }
        footnote="Self-merged PRs without reviews are excluded"
        icon={<Timer className="size-4" />}
        iconClasses="bg-background text-warning"
      />
      <KpiCard
        testId="kpi-churn-rate"
        title="Churn Rate"
        value={`${summary.churnRatePercent.toFixed(1)}%`}
        footnote="Share of merged PRs that were reverts"
        icon={<Undo2 className="size-4" />}
        iconClasses="bg-background text-danger"
      />
    </div>
  );
}
