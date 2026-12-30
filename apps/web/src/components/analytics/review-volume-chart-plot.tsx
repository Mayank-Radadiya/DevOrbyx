import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { analyticsAxisTick, analyticsTooltipStyle } from "./analytics-chart-style";
import { formatDayLabel, formatDayTooltip, type RepoMetricPoint } from "./types";

/** Plots the repository review count by day. */
export function ReviewVolumeChartPlot({ data }: { data: RepoMetricPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
        <CartesianGrid strokeDasharray="4 4" className="stroke-hairline" vertical={false} />
        <XAxis
          dataKey="date"
          tickFormatter={formatDayLabel}
          tick={analyticsAxisTick}
          tickLine={false}
          axisLine={false}
          minTickGap={24}
        />
        <YAxis
          allowDecimals={false}
          tick={analyticsAxisTick}
          tickLine={false}
          axisLine={false}
        />
        <Tooltip
          labelFormatter={(label) => formatDayTooltip(String(label)) + " UTC"}
          formatter={(value) => [String(value), "PR Reviews"]}
          cursor={{ fill: "var(--surface-hover)" }}
          contentStyle={analyticsTooltipStyle}
        />
        <Bar dataKey="totalPrReviews" name="PR Reviews" fill="var(--accent)" isAnimationActive={false} radius={[3, 3, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
