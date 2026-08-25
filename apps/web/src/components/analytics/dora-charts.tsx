"use client";

import { useMemo } from "react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
} from "recharts";
import { LifeBuoy, Rocket, Clock, AlertTriangle } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatMinutesHuman } from "./dora-kpis";
import type { DoraTimeSeriesPoint } from "@/lib/dora";

export interface DoraChartsProps {
  timeSeries: DoraTimeSeriesPoint[];
  isLoading?: boolean;
}

function formatDayLabel(isoDate: string): string {
  try {
    const parts = isoDate.split("-");
    if (parts.length === 3) {
      const d = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
      return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
    }
    return isoDate;
  } catch {
    return isoDate;
  }
}

function formatDayTooltip(isoDate: string): string {
  try {
    const parts = isoDate.split("-");
    if (parts.length === 3) {
      const d = new Date(Date.UTC(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])));
      return d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      });
    }
    return isoDate;
  } catch {
    return isoDate;
  }
}

export function DoraCharts({ timeSeries = [], isLoading = false }: DoraChartsProps) {
  const hasData = timeSeries.length > 0;

  // Compute MTTR max for sensible Y-axis scaling
  const maxMttr = useMemo(() => {
    let max = 60;
    for (const p of timeSeries) {
      if (p.meanTimeToRecoveryMinutes > max) max = p.meanTimeToRecoveryMinutes;
    }
    return Math.ceil(max * 1.15);
  }, [timeSeries]);

  const maxLeadTime = useMemo(() => {
    let max = 60;
    for (const p of timeSeries) {
      if (p.medianLeadTimeMinutes !== null && p.medianLeadTimeMinutes > max) {
        max = p.medianLeadTimeMinutes;
      }
    }
    return Math.ceil(max * 1.15);
  }, [timeSeries]);

  const maxDeployments = useMemo(() => {
    let max = 5;
    for (const p of timeSeries) {
      if (p.deployments > max) max = p.deployments;
    }
    return Math.ceil(max * 1.2);
  }, [timeSeries]);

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
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={timeSeries}
                    margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="mttrGradient" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="#ef4444" stopOpacity={0.4} />
                        <stop offset="95%" stopColor="#ef4444" stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      className="stroke-border/40"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="date"
                      tickFormatter={formatDayLabel}
                      tick={{ fontSize: 11 }}
                      className="fill-muted-foreground"
                      tickLine={false}
                      axisLine={false}
                      minTickGap={24}
                    />
                    <YAxis
                      domain={[0, maxMttr]}
                      tick={{ fontSize: 11 }}
                      className="fill-muted-foreground"
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v: number) => (v >= 60 ? `${Math.round(v / 60)}h` : `${v}m`)}
                    />
                    <Tooltip
                      labelFormatter={(label) => formatDayTooltip(String(label))}
                      formatter={(value, name) => {
                        if (name === "meanTimeToRecoveryMinutes") {
                          return [formatMinutesHuman(Number(value)), "MTTR"];
                        }
                        return [value, "Resolved Incidents"];
                      }}
                      contentStyle={{
                        background: "hsl(var(--card))",
                        border: "1px solid hsl(var(--border))",
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                    />
                    <Area
                      type="monotone"
                      dataKey="meanTimeToRecoveryMinutes"
                      stroke="#ef4444"
                      strokeWidth={2}
                      fill="url(#mttrGradient)"
                      activeDot={{ r: 4 }}
                    />
                  </AreaChart>
                </ResponsiveContainer>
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
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={timeSeries} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      className="stroke-border/40"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="date"
                      tickFormatter={formatDayLabel}
                      tick={{ fontSize: 11 }}
                      className="fill-muted-foreground"
                      tickLine={false}
                      axisLine={false}
                      minTickGap={24}
                    />
                    <YAxis
                      domain={[0, maxDeployments]}
                      allowDecimals={false}
                      tick={{ fontSize: 11 }}
                      className="fill-muted-foreground"
                      tickLine={false}
                      axisLine={false}
                    />
                    <Tooltip
                      labelFormatter={(label) => formatDayTooltip(String(label))}
                      formatter={(value, name) => {
                        if (name === "deployments") return [value, "Total Deployments"];
                        if (name === "failedDeployments") return [value, "Failed Deployments"];
                        if (name === "changeFailureRate")
                          return [`${Number(value).toFixed(1)}%`, "CFR"];
                        return [value, name];
                      }}
                      contentStyle={{
                        background: "hsl(var(--card))",
                        border: "1px solid hsl(var(--border))",
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                    />
                    <Bar
                      dataKey="deployments"
                      fill="#3b82f6"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                    />
                    <Bar
                      dataKey="failedDeployments"
                      fill="#f43f5e"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={28}
                    />
                  </BarChart>
                </ResponsiveContainer>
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
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={timeSeries} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid
                      strokeDasharray="3 3"
                      className="stroke-border/40"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="date"
                      tickFormatter={formatDayLabel}
                      tick={{ fontSize: 11 }}
                      className="fill-muted-foreground"
                      tickLine={false}
                      axisLine={false}
                      minTickGap={24}
                    />
                    <YAxis
                      domain={[0, maxLeadTime]}
                      tick={{ fontSize: 11 }}
                      className="fill-muted-foreground"
                      tickLine={false}
                      axisLine={false}
                      tickFormatter={(v: number) => (v >= 60 ? `${Math.round(v / 60)}h` : `${v}m`)}
                    />
                    <Tooltip
                      labelFormatter={(label) => formatDayTooltip(String(label))}
                      formatter={(value) => [formatMinutesHuman(Number(value)), "Median Lead Time"]}
                      contentStyle={{
                        background: "hsl(var(--card))",
                        border: "1px solid hsl(var(--border))",
                        borderRadius: 8,
                        fontSize: 12,
                      }}
                    />
                    <Bar
                      dataKey="medianLeadTimeMinutes"
                      fill="#10b981"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={32}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
