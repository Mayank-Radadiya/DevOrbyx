"use client";

import dynamic from "next/dynamic";
import { LifeBuoy, Rocket, Clock, AlertTriangle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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
  const hasData = timeSeries.length > 0;

  return (
    <div className="space-y-6" data-testid="dora-charts">
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        {/* 1. MTTR Trends Over Time Chart */}
        <Card className="border-border/80 bg-card shadow-xs" data-testid="chart-mttr">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="flex size-8 items-center justify-center rounded-lg bg-red-500/10 text-red-500">
                  <LifeBuoy className="size-4" />
                </div>
                <div>
                  <CardTitle className="text-base font-semibold">
                    Mean Time to Recovery (MTTR)
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Average time to restore service per day for resolved outages
                  </CardDescription>
                </div>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  <span className="size-2.5 rounded-full bg-red-500" />
                  <span>MTTR (mins)</span>
                </span>
                <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  <span className="size-2.5 rounded-full bg-amber-400" />
                  <span>Incidents</span>
                </span>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            {isLoading ? (
              <div className="h-64 w-full animate-pulse rounded-lg bg-muted/40" />
            ) : !hasData ? (
              <div className="flex h-64 flex-col items-center justify-center gap-2 text-muted-foreground">
                <LifeBuoy className="size-8 opacity-40" />
                <p className="text-xs">No outage data recorded in this date range.</p>
              </div>
            ) : (
              <div className="h-64 w-full">
                <RecoveryTimePlot timeSeries={timeSeries} />
              </div>
            )}
          </CardContent>
        </Card>

        {/* 2. Change Failure Rate (CFR) & Deployments Chart */}
        <Card className="border-border/80 bg-card shadow-xs" data-testid="chart-cfr">
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="flex size-8 items-center justify-center rounded-lg bg-amber-500/10 text-amber-500">
                  <AlertTriangle className="size-4" />
                </div>
                <div>
                  <CardTitle className="text-base font-semibold">
                    Change Failure Rate &amp; Deployments
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Production releases vs incidents causing degraded performance
                  </CardDescription>
                </div>
              </div>
              <div className="flex items-center gap-3 text-xs">
                <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  <span className="size-2.5 rounded-full bg-blue-500" />
                  <span>Total Deploys</span>
                </span>
                <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                  <span className="size-2.5 rounded-full bg-rose-500" />
                  <span>Failed Deploys</span>
                </span>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            {isLoading ? (
              <div className="h-64 w-full animate-pulse rounded-lg bg-muted/40" />
            ) : !hasData ? (
              <div className="flex h-64 flex-col items-center justify-center gap-2 text-muted-foreground">
                <Rocket className="size-8 opacity-40" />
                <p className="text-xs">No deployment data available in this date range.</p>
              </div>
            ) : (
              <div className="h-64 w-full">
                <ChangeFailurePlot timeSeries={timeSeries} />
              </div>
            )}
          </CardContent>
        </Card>

        {/* 3. Lead Time for Changes Chart */}
        <Card
          className="border-border/80 bg-card shadow-xs lg:col-span-2"
          data-testid="chart-lead-time"
        >
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="flex size-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-500">
                  <Clock className="size-4" />
                </div>
                <div>
                  <CardTitle className="text-base font-semibold">Lead Time for Changes</CardTitle>
                  <CardDescription className="text-xs">
                    Median duration from pull request opened to production merge
                  </CardDescription>
                </div>
              </div>
              <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <span className="size-2.5 rounded-full bg-emerald-500" />
                <span>Median Lead Time (mins)</span>
              </div>
            </div>
          </CardHeader>
          <CardContent className="pt-4">
            {isLoading ? (
              <div className="h-64 w-full animate-pulse rounded-lg bg-muted/40" />
            ) : !hasData ? (
              <div className="flex h-64 flex-col items-center justify-center gap-2 text-muted-foreground">
                <Clock className="size-8 opacity-40" />
                <p className="text-xs">No PR lead time records found in this date range.</p>
              </div>
            ) : (
              <div className="h-64 w-full">
                <LeadTimePlot timeSeries={timeSeries} />
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
