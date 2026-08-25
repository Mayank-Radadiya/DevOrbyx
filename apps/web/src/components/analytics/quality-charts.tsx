"use client";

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
import { GitPullRequest } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatMinutesHuman } from "./dora-kpis";
import type { QualityScatterPoint } from "@/lib/quality";

export interface QualityChartsProps {
  scatter?: QualityScatterPoint[];
  isLoading?: boolean;
}

const OUTLIER_PR_SIZE_THRESHOLD_LINES = 2000;

export function QualityCharts({ scatter = [], isLoading = false }: QualityChartsProps) {
  const hasData = scatter.length > 0;

  const maxReviewMinutes = useMemo(() => {
    let max = 60;
    for (const p of scatter) {
      if (p.reviewMinutes > max) max = p.reviewMinutes;
    }
    return Math.ceil(max * 1.15);
  }, [scatter]);

  const normalPoints = useMemo(() => scatter.filter((p) => !p.isRevert), [scatter]);
  const revertPoints = useMemo(() => scatter.filter((p) => p.isRevert), [scatter]);
  const outlierCount = useMemo(
    () => scatter.filter((p) => p.sizeLines > OUTLIER_PR_SIZE_THRESHOLD_LINES).length,
    [scatter]
  );

  return (
    <div className="space-y-6" data-testid="quality-charts">
      <Card className="border-border/80 bg-card shadow-xs" data-testid="chart-size-vs-review">
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex size-8 items-center justify-center rounded-lg bg-blue-500/10 text-blue-500">
                <GitPullRequest className="size-4" />
              </div>
              <div>
                <CardTitle className="text-base font-semibold">PR Size vs Review Time</CardTitle>
                <CardDescription className="text-xs">
                  Each point is one reviewed PR — bigger PRs should take longer to review
                </CardDescription>
              </div>
            </div>
            <div className="flex items-center gap-3 text-xs">
              <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <span className="size-2.5 rounded-full bg-blue-500" />
                <span>PRs</span>
              </span>
              <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
                <span className="size-2.5 rounded-full bg-red-500" />
                <span>Reverts</span>
              </span>
            </div>
          </div>
        </CardHeader>
        <CardContent className="pt-4">
          {isLoading ? (
            <div className="h-64 w-full animate-pulse rounded-lg bg-muted/40" />
          ) : !hasData ? (
            <div className="flex h-64 flex-col items-center justify-center gap-2 text-muted-foreground">
              <GitPullRequest className="size-8 opacity-40" />
              <p className="text-xs">No reviewed PRs found in this date range.</p>
            </div>
          ) : (
            <div className="h-64 w-full">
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
                      if (name === "PR Size")
                        return [`${Number(value).toLocaleString()} lines`, "PR Size"];
                      if (name === "Review Time")
                        return [formatMinutesHuman(Number(value)), "Review Time"];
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
              {outlierCount > 0 && (
                <p className="mt-1 text-center text-[11px] text-muted-foreground">
                  {outlierCount} PR{outlierCount === 1 ? "" : "s"} over{" "}
                  {OUTLIER_PR_SIZE_THRESHOLD_LINES.toLocaleString()} lines shown for context but
                  excluded from the size average.
                </p>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
