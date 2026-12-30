import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { analyticsAxisTick, analyticsTooltipStyle } from "./analytics-chart-style";
import { formatDayLabel, formatDayTooltip, type RepoMetricPoint } from "./types";

/** Plots the repository approval rate by day. */
export function ApprovalRateChartPlot({ data }: { data: RepoMetricPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart title="Daily AI approval rate" data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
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
          domain={[0, 100]}
          tick={analyticsAxisTick}
          tickLine={false}
          axisLine={false}
          tickFormatter={(v: number) => `${v}%`}
        />
        <Tooltip
          labelFormatter={(label) => formatDayTooltip(String(label)) + " UTC"}
          formatter={(value) => [`${Number(value).toFixed(1)}%`, "Approval Rate"]}
          contentStyle={analyticsTooltipStyle}
        />
        <Line
          type="monotone"
          dataKey="aiApprovalRate"
          name="Approval Rate"
          stroke="var(--success)"
          isAnimationActive={false}
          strokeWidth={2}
          dot={data.length === 1}
          activeDot={{ r: 4 }}
          connectNulls
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
