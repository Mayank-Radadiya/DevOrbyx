"use client";

import dynamic from "next/dynamic";
import { LifeBuoy, Clock, AlertTriangle } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatMinutesHuman } from "./dora-kpis";
import type { DoraTimeSeriesPoint } from "@/lib/dora";
import { ChartLoading } from "@/components/ui/chart-loading";

const RecoveryTimePlot = dynamic(
  () => import("./dora-chart-plots").then((module) => module.RecoveryTimePlot),
  {
    loading: ChartLoading,
    ssr: false,
  }
);
const ChangeFailurePlot = dynamic(
  () => import("./dora-chart-plots").then((module) => module.ChangeFailurePlot),
  {
    loading: ChartLoading,
    ssr: false,
  }
);
const LeadTimePlot = dynamic(
  () => import("./dora-chart-plots").then((module) => module.LeadTimePlot),
  {
    loading: ChartLoading,
    ssr: false,
  }
);

export interface DoraChartsProps {
  timeSeries: DoraTimeSeriesPoint[];
  isLoading?: boolean;
}

/** Displays DORA chart cards with their existing loading and empty states. */
export function DoraCharts({ timeSeries = [], isLoading = false }: DoraChartsProps) {
  const latestRecovery = timeSeries.findLast((point) => point.resolvedIncidents > 0);
  const latestDeployment = timeSeries.findLast((point) => point.deployments > 0);
  const latestLeadTime = timeSeries.findLast((point) => point.medianLeadTimeMinutes !== null);

  return (
    <div className="space-y-6" data-testid="dora-charts">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 1. MTTR Trends Over Time Chart */}
        <Card className="min-w-0 bg-surface" data-testid="chart-mttr">
          <CardHeader className="gap-2 px-4 pb-2 pt-4 sm:px-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-danger">
                  <LifeBuoy className="size-4" />
                </div>
                <div>
                  <CardTitle role="heading" aria-level={2} className="text-base leading-snug">
                    Mean Time to Recovery (MTTR)
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Average time to restore service per day for resolved outages
                  </CardDescription>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <span className="size-2.5 rounded-full bg-danger" />
                  <span>MTTR (mins)</span>
                </span>
              </div>
            </div>
          </CardHeader>
          <CardContent className="px-4 pt-4 sm:px-6 [&_[data-slot=skeleton]]:bg-border">
            {isLoading ? (
              <div className="h-70 pb-6">
                <ChartLoading />
              </div>
            ) : !latestRecovery ? (
              <EmptyState
                heading="h3"
                className="h-70 justify-center"
                title="No outage data recorded in this date range."
              />
            ) : (
              <figure className="min-w-0 [&_.recharts-surface]:focus-visible:outline-2 [&_.recharts-surface]:focus-visible:outline-ring">
                <div className="h-64 w-full min-w-0">
                  <RecoveryTimePlot timeSeries={timeSeries} />
                </div>
                <figcaption className="mt-2 text-xs tabular-nums text-muted-foreground">
                  <>
                    {latestRecovery.date} ·{" "}
                    {formatMinutesHuman(latestRecovery.meanTimeToRecoveryMinutes)} to recover ·{" "}
                    {latestRecovery.resolvedIncidents} resolved incidents
                  </>
                </figcaption>
              </figure>
            )}
          </CardContent>
        </Card>

        {/* 2. Change Failure Rate (CFR) & Deployments Chart */}
        <Card className="min-w-0 bg-surface" data-testid="chart-cfr">
          <CardHeader className="gap-2 px-4 pb-2 pt-4 sm:px-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-warning">
                  <AlertTriangle className="size-4" />
                </div>
                <div>
                  <CardTitle role="heading" aria-level={2} className="text-base leading-snug">
                    Change Failure Rate &amp; Deployments
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Production releases vs incidents causing degraded performance
                  </CardDescription>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <span className="size-2.5 rounded-full bg-primary" />
                  <span>Total Deploys</span>
                </span>
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <span className="size-2.5 rounded-full bg-danger" />
                  <span>Failed Deploys</span>
                </span>
              </div>
            </div>
          </CardHeader>
          <CardContent className="px-4 pt-4 sm:px-6 [&_[data-slot=skeleton]]:bg-border">
            {isLoading ? (
              <div className="h-70 pb-6">
                <ChartLoading />
              </div>
            ) : !latestDeployment ? (
              <EmptyState
                heading="h3"
                className="h-70 justify-center"
                title="No deployment data available in this date range."
              />
            ) : (
              <figure className="min-w-0 [&_.recharts-surface]:focus-visible:outline-2 [&_.recharts-surface]:focus-visible:outline-ring">
                <div className="h-64 w-full min-w-0">
                  <ChangeFailurePlot timeSeries={timeSeries} />
                </div>
                <figcaption className="mt-2 text-xs tabular-nums text-muted-foreground">
                  <>
                    {latestDeployment.date} · {latestDeployment.deployments} deployments ·{" "}
                    {latestDeployment.failedDeployments} failed
                  </>
                </figcaption>
              </figure>
            )}
          </CardContent>
        </Card>

        {/* 3. Lead Time for Changes Chart */}
        <Card className="min-w-0 bg-surface lg:col-span-2" data-testid="chart-lead-time">
          <CardHeader className="gap-2 px-4 pb-2 pt-4 sm:px-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-2">
                <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-background text-success">
                  <Clock className="size-4" />
                </div>
                <div>
                  <CardTitle role="heading" aria-level={2} className="text-base leading-snug">
                    Lead Time for Changes
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Median duration from pull request opened to production merge
                  </CardDescription>
                </div>
              </div>
              <div className="flex items-center gap-1 text-xs text-muted-foreground">
                <span className="size-2.5 rounded-full bg-success" />
                <span>Median Lead Time (mins)</span>
              </div>
            </div>
          </CardHeader>
          <CardContent className="px-4 pt-4 sm:px-6 [&_[data-slot=skeleton]]:bg-border">
            {isLoading ? (
              <div className="h-70 pb-6">
                <ChartLoading />
              </div>
            ) : !latestLeadTime ? (
              <EmptyState
                heading="h3"
                className="h-70 justify-center"
                title="No PR lead time records found in this date range."
              />
            ) : (
              <figure className="min-w-0 [&_.recharts-surface]:focus-visible:outline-2 [&_.recharts-surface]:focus-visible:outline-ring">
                <div className="h-64 w-full min-w-0">
                  <LeadTimePlot timeSeries={timeSeries} />
                </div>
                <figcaption className="mt-2 text-xs tabular-nums text-muted-foreground">
                  <>
                    {latestLeadTime.date} · Median lead time{" "}
                    {latestLeadTime.medianLeadTimeMinutes === null
                      ? "unavailable"
                      : formatMinutesHuman(latestLeadTime.medianLeadTimeMinutes)}
                  </>
                </figcaption>
              </figure>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
