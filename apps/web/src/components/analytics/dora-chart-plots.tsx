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
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={timeSeries} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
        <defs>
          <linearGradient id="mttrGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="5%" stopColor="#ef4444" stopOpacity={0.4} />
            <stop offset="95%" stopColor="#ef4444" stopOpacity={0.0} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="3 3" className="stroke-border/40" vertical={false} />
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
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={timeSeries} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" className="stroke-border/40" vertical={false} />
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
            if (name === "changeFailureRate") return [`${Number(value).toFixed(1)}%`, "CFR"];
            return [value, name];
          }}
          contentStyle={{
            background: "hsl(var(--card))",
            border: "1px solid hsl(var(--border))",
            borderRadius: 8,
            fontSize: 12,
          }}
        />
        <Bar dataKey="deployments" fill="#3b82f6" radius={[4, 4, 0, 0]} maxBarSize={28} />
        <Bar dataKey="failedDeployments" fill="#f43f5e" radius={[4, 4, 0, 0]} maxBarSize={28} />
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
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={timeSeries} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" className="stroke-border/40" vertical={false} />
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
        <Bar dataKey="medianLeadTimeMinutes" fill="#10b981" radius={[4, 4, 0, 0]} maxBarSize={32} />
      </BarChart>
    </ResponsiveContainer>
  );
}
