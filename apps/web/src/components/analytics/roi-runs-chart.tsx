"use client";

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
import { Calendar } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { RoiTrendPoint } from "@/lib/roi-analytics";

interface RoiRunsChartProps {
  trend: RoiTrendPoint[];
}

/** Task 173 — daily runs over trailing window, completed vs failed, UTC buckets. */
export function RoiRunsChart({ trend }: RoiRunsChartProps) {
  return (
    <Card className="border-border/80 bg-card shadow-xs">
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-semibold">Runs — last 30 days</CardTitle>
        <CardDescription className="text-xs">
          Daily completed runs vs failures (test failures + budget pauses)
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-4">
        {trend.length === 0 ? (
          <div className="flex h-48 flex-col items-center justify-center gap-2 text-muted-foreground">
            <Calendar className="size-8 text-muted-foreground/40" />
            <p className="text-sm">No runs in this time range.</p>
          </div>
        ) : (
          <div className="h-48 w-full" data-testid="roi-runs-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trend} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
                <CartesianGrid
                  strokeDasharray="4 4"
                  className="stroke-border/40"
                  vertical={false}
                />
                <XAxis
                  dataKey="date"
                  tickFormatter={(d: string) => d.slice(5)}
                  tick={{ fontSize: 11 }}
                  className="fill-muted-foreground"
                  tickLine={false}
                  axisLine={false}
                  minTickGap={24}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fontSize: 11 }}
                  className="fill-muted-foreground"
                  tickLine={false}
                  axisLine={false}
                />
                <Tooltip
                  cursor={{ fill: "hsl(var(--muted))", opacity: 0.4 }}
                  contentStyle={{
                    background: "hsl(var(--card))",
                    border: "1px solid hsl(var(--border))",
                    borderRadius: 8,
                    fontSize: 12,
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="completed" name="Completed" fill="#10b981" radius={[3, 3, 0, 0]} />
                <Bar dataKey="failed" name="Failed" fill="#ef4444" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
