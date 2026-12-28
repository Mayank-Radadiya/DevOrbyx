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
    <ResponsiveContainer width="100%" height="100%">
      <ScatterChart margin={{ top: 10, right: 16, left: -8, bottom: 0 }}>
        <CartesianGrid strokeDasharray="3 3" className="stroke-border/40" />
        <XAxis
          type="number"
          dataKey="sizeLines"
          name="PR Size"
          tick={{ fontSize: 11 }}
          className="fill-muted-foreground"
          tickLine={false}
          axisLine={false}
          tickFormatter={(v: number) => `${v.toLocaleString()}L`}
        />
        <YAxis
          type="number"
          dataKey="reviewMinutes"
          name="Review Time"
          domain={[0, maxReviewMinutes]}
          tick={{ fontSize: 11 }}
          className="fill-muted-foreground"
          tickLine={false}
          axisLine={false}
          tickFormatter={(v: number) => (v >= 60 ? `${Math.round(v / 60)}h` : `${v}m`)}
        />
        <ZAxis range={[40, 40]} />
        <Tooltip
          cursor={{ strokeDasharray: "3 3" }}
          formatter={(value, name) => {
            if (name === "PR Size") return [`${Number(value).toLocaleString()} lines`, "PR Size"];
            if (name === "Review Time") return [formatMinutesHuman(Number(value)), "Review Time"];
            return [value, String(name)];
          }}
          labelFormatter={() => ""}
          contentStyle={{
            background: "hsl(var(--card))",
            border: "1px solid hsl(var(--border))",
            borderRadius: 8,
            fontSize: 12,
          }}
        />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Scatter name="PRs" data={normalPoints} fill="#3b82f6" fillOpacity={0.7} />
        <Scatter name="Reverts" data={revertPoints} fill="#ef4444" fillOpacity={0.7} />
      </ScatterChart>
    </ResponsiveContainer>
  );
}
