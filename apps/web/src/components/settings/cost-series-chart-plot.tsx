import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { CostSeriesPoint } from "./cost-series-chart";

/** Plots daily LLM spend. */
export function CostSeriesChartPlot({ data }: { data: CostSeriesPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart
        aria-label="Daily LLM spend"
        className="tabular-nums"
        data={data}
        margin={{ top: 8, right: 8, bottom: 0, left: 0 }}
      >
        <CartesianGrid stroke="var(--border)" strokeDasharray="4 4" vertical={false} />
        <XAxis
          dataKey="day"
          tickFormatter={(d: string) => d.slice(5)}
          tick={{ fontSize: 12, fill: "var(--text-muted)" }}
          tickLine={false}
          axisLine={false}
          minTickGap={24}
        />
        <YAxis
          tickFormatter={(v: number) => `$${v.toFixed(2)}`}
          tick={{ fontSize: 12, fill: "var(--text-muted)" }}
          tickLine={false}
          axisLine={false}
        />
        <Tooltip
          formatter={(value) => [`$${Number(value).toFixed(6)}`, "Spend"]}
          cursor={{ fill: "var(--bg)", opacity: 0.6 }}
          itemStyle={{ color: "var(--text)" }}
          contentStyle={{
            background: "var(--bg)",
            border: "1px solid var(--border)",
            borderRadius: "var(--radius-control)",
            color: "var(--text)",
            fontSize: 12,
          }}
        />
        <Bar
          dataKey="total"
          fill="var(--primary)"
          isAnimationActive={false}
          radius={[3, 3, 0, 0]}
        />
      </BarChart>
    </ResponsiveContainer>
  );
}
