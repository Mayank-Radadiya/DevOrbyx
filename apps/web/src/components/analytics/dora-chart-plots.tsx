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
import { formatMinutesHuman } from "./dora-kpis";
import { analyticsAxisTick, analyticsTooltipStyle } from "./analytics-chart-style";
import type { DoraTimeSeriesPoint } from "@/lib/dora";

type PlotProps = { timeSeries: DoraTimeSeriesPoint[] };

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

/** Renders the mean recovery time plot. */
export function RecoveryTimePlot({ timeSeries }: PlotProps) {
  // Compute MTTR max for sensible Y-axis scaling
  const maxMttr = useMemo(() => {
    let max = 60;
    for (const p of timeSeries) {
      if (p.meanTimeToRecoveryMinutes > max) max = p.meanTimeToRecoveryMinutes;
    }
    return Math.ceil(max * 1.15);
  }, [timeSeries]);
  return (
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <AreaChart
        title="Mean time to recovery by day"
        data={timeSeries}
        margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
      >
        <defs>
          <linearGradient id="mttrGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="var(--danger)" stopOpacity={0.4} />
            <stop offset="95%" stopColor="var(--danger)" stopOpacity={0.0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" className="stroke-border" vertical={false} />
        <XAxis
          dataKey="date"
          tickFormatter={formatDayLabel}
          tick={analyticsAxisTick}
          tickLine={false}
          axisLine={false}
          minTickGap={24}
        />
        <YAxis
          domain={[0, maxMttr]}
          tick={analyticsAxisTick}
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
          contentStyle={analyticsTooltipStyle}
          itemStyle={{ color: "var(--text)" }}
          labelStyle={{ color: "var(--text-muted)" }}
        />
        <Area
          type="monotone"
          dataKey="meanTimeToRecoveryMinutes"
          stroke="var(--danger)"
          strokeWidth={2}
          fill="url(#mttrGradient)"
          activeDot={{ r: 4 }}
        />
      </AreaChart>
    </ResponsiveContainer>
  );
}

/** Renders the change failure rate plot. */
export function ChangeFailurePlot({ timeSeries }: PlotProps) {
  const maxDeployments = useMemo(() => {
    let max = 5;
    for (const p of timeSeries) {
      if (p.deployments > max) max = p.deployments;
    }
    return Math.ceil(max * 1.2);
  }, [timeSeries]);
  return (
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <BarChart
        title="Total and failed deployments by day"
        data={timeSeries}
        margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
      >
        <CartesianGrid strokeDasharray="3 3" className="stroke-border" vertical={false} />
        <XAxis
          dataKey="date"
          tickFormatter={formatDayLabel}
          tick={analyticsAxisTick}
          tickLine={false}
          axisLine={false}
          minTickGap={24}
        />
        <YAxis
          domain={[0, maxDeployments]}
          allowDecimals={false}
          tick={analyticsAxisTick}
          tickLine={false}
          axisLine={false}
        />
        <Tooltip
          labelFormatter={(label) => formatDayTooltip(String(label))}
          formatter={(value, name) => {
            if (name === "deployments") return [value, "Total Deployments"];
            if (name === "failedDeployments") return [value, "Failed Deployments"];
            if (name === "changeFailureRate") return [`${Number(value).toFixed(1)}%`, "CFR"];
            return [value, name];
          }}
          contentStyle={analyticsTooltipStyle}
          itemStyle={{ color: "var(--text)" }}
          labelStyle={{ color: "var(--text-muted)" }}
        />
        <Bar dataKey="deployments" fill="var(--accent)" radius={[4, 4, 0, 0]} maxBarSize={28} />
        <Bar
          dataKey="failedDeployments"
          fill="var(--danger)"
          stroke="var(--bg)"
          strokeDasharray="2 2"
          radius={[4, 4, 0, 0]}
          maxBarSize={28}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}

/** Renders the median lead time plot. */
export function LeadTimePlot({ timeSeries }: PlotProps) {
  const maxLeadTime = useMemo(() => {
    let max = 60;
    for (const p of timeSeries) {
      if (p.medianLeadTimeMinutes !== null && p.medianLeadTimeMinutes > max) {
        max = p.medianLeadTimeMinutes;
      }
    }
    return Math.ceil(max * 1.15);
  }, [timeSeries]);
  return (
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <BarChart
        title="Median lead time for changes by day"
        data={timeSeries}
        margin={{ top: 10, right: 10, left: -20, bottom: 0 }}
      >
        <CartesianGrid strokeDasharray="3 3" className="stroke-border" vertical={false} />
        <XAxis
          dataKey="date"
          tickFormatter={formatDayLabel}
          tick={analyticsAxisTick}
          tickLine={false}
          axisLine={false}
          minTickGap={24}
        />
        <YAxis
          domain={[0, maxLeadTime]}
          tick={analyticsAxisTick}
          tickLine={false}
          axisLine={false}
          tickFormatter={(v: number) => (v >= 60 ? `${Math.round(v / 60)}h` : `${v}m`)}
        />
        <Tooltip
          labelFormatter={(label) => formatDayTooltip(String(label))}
          formatter={(value) => [formatMinutesHuman(Number(value)), "Median Lead Time"]}
          contentStyle={analyticsTooltipStyle}
          itemStyle={{ color: "var(--text)" }}
          labelStyle={{ color: "var(--text-muted)" }}
        />
        <Bar
          dataKey="medianLeadTimeMinutes"
          fill="var(--success)"
          radius={[4, 4, 0, 0]}
          maxBarSize={32}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}
