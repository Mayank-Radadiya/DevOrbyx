import { useMemo } from "react";
import {
  ResponsiveContainer,
  ScatterChart,
  Scatter,
  XAxis,
  YAxis,
  ZAxis,
  CartesianGrid,
  Tooltip,
  Legend,
} from "recharts";
import { formatMinutesHuman } from "./dora-kpis";
import { analyticsAxisTick, analyticsTooltipStyle } from "./analytics-chart-style";
import type { QualityScatterPoint } from "@/lib/quality";
/** Plots normal and reverted PRs against size and review duration. */
export function QualityChartPlot({ scatter }: { scatter: QualityScatterPoint[] }) {
  const maxReviewMinutes = useMemo(() => {
    let max = 60;
    for (const p of scatter) {
      if (p.reviewMinutes > max) max = p.reviewMinutes;
    }
    return Math.ceil(max * 1.15);
  }, [scatter]);

  const normalPoints = useMemo(() => scatter.filter((p) => !p.isRevert), [scatter]);
  const revertPoints = useMemo(() => scatter.filter((p) => p.isRevert), [scatter]);
  return (
    <ResponsiveContainer width="100%" height="100%" minWidth={0}>
      <ScatterChart
        title="Pull request size and review time"
        margin={{ top: 10, right: 16, left: -8, bottom: 0 }}
      >
        <CartesianGrid strokeDasharray="3 3" className="stroke-border" />
        <XAxis
          type="number"
          dataKey="sizeLines"
          name="PR Size"
          tick={analyticsAxisTick}
          tickLine={false}
          axisLine={false}
          tickFormatter={(v: number) => `${v.toLocaleString("en-US")}L`}
        />
        <YAxis
          type="number"
          dataKey="reviewMinutes"
          name="Review Time"
          domain={[0, maxReviewMinutes]}
          tick={analyticsAxisTick}
          tickLine={false}
          axisLine={false}
          tickFormatter={(v: number) => (v >= 60 ? `${Math.round(v / 60)}h` : `${v}m`)}
        />
        <ZAxis range={[40, 40]} />
        <Tooltip
          cursor={{ strokeDasharray: "3 3" }}
          formatter={(value, name) => {
            if (name === "PR Size") return [`${Number(value).toLocaleString("en-US")} lines`, "PR Size"];
            if (name === "Review Time") return [formatMinutesHuman(Number(value)), "Review Time"];
            return [value, String(name)];
          }}
          labelFormatter={() => ""}
          contentStyle={analyticsTooltipStyle}
          itemStyle={{ color: "var(--text)" }}
          labelStyle={{ color: "var(--text-muted)" }}
        />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Scatter isAnimationActive={false} name="PRs" data={normalPoints} fill="var(--accent)" />
        <Scatter
          isAnimationActive={false}
          name="Reverts"
          shape="diamond"
          legendType="diamond"
          data={revertPoints}
          fill="var(--danger)"
        />
      </ScatterChart>
    </ResponsiveContainer>
  );
}
