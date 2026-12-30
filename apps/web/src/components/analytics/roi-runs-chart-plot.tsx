import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { analyticsAxisTick, analyticsTooltipStyle } from "./analytics-chart-style";
import type { RoiTrendPoint } from "@/lib/roi-analytics";

/** Plots completed and failed runs by day. */
export function RoiRunsChartPlot({ trend }: { trend: RoiTrendPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <BarChart
        title="Completed and failed runs by day"
        data={trend}
        margin={{ top: 8, right: 8, bottom: 0, left: -18 }}
      >
        <CartesianGrid strokeDasharray="4 4" className="stroke-border" vertical={false} />
        <XAxis
          dataKey="date"
          tickFormatter={(d: string) => d.slice(5)}
          tick={analyticsAxisTick}
          tickLine={false}
          axisLine={false}
          minTickGap={24}
        />
        <YAxis allowDecimals={false} tick={analyticsAxisTick} tickLine={false} axisLine={false} />
        <Tooltip
          cursor={{ fill: "var(--surface)", opacity: 0.4 }}
          contentStyle={analyticsTooltipStyle}
          itemStyle={{ color: "var(--text)" }}
          labelStyle={{ color: "var(--text-muted)" }}
        />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Bar isAnimationActive={false} dataKey="completed" name="Completed" fill="var(--success)" radius={[3, 3, 0, 0]} />
        <Bar isAnimationActive={false}
          dataKey="failed"
          name="Failed"
          fill="var(--danger)"
          stroke="var(--bg)"
          strokeDasharray="2 2"
          radius={[3, 3, 0, 0]}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}
