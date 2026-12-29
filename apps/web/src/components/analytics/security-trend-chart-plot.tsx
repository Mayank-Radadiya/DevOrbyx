import {
  Line,
  LineChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { analyticsAxisTick, analyticsTooltipStyle } from "./analytics-chart-style";
import { formatDayLabel, formatDayTooltip, type RepoMetricPoint } from "./types";

/** Plots guardrail and critical findings by day. */
export function SecurityTrendChartPlot({ data }: { data: RepoMetricPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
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
          contentStyle={analyticsTooltipStyle}
        />
        <Legend wrapperStyle={{ fontSize: 12 }} />
        <Line
          type="monotone"
          dataKey="totalGuardrailViolations"
          name="Total Violations"
          stroke="var(--text-muted)"
          dot={data.length === 1}
          isAnimationActive={false}
          strokeWidth={2}
          connectNulls
        />
        <Line
          type="monotone"
          dataKey="criticalViolations"
          name="Critical Violations"
          stroke="var(--danger)"
          strokeDasharray="4 3"
          dot={data.length === 1}
          isAnimationActive={false}
          strokeWidth={2}
          connectNulls
        />
      </LineChart>
    </ResponsiveContainer>
  );
}
