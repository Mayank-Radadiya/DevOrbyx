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
import type { RoiWeeklyPoint } from "@/lib/roi/queries";

interface RoiTrendChartProps {
  trend: RoiWeeklyPoint[];
}

/** Task 198 — weekly summed hours saved (methodology-based, not run counts). */
export function RoiTrendChart({ trend }: RoiTrendChartProps) {
  const hasData = trend.some((p) => p.hoursSaved > 0);
  return (
    <Card className="border-border/80 bg-card shadow-xs">
      <CardHeader className="pb-2">
        <CardTitle className="text-base font-semibold">Hours saved — trend over time</CardTitle>
        <CardDescription className="text-xs">
          Summed per-PR hours saved per week (UTC Monday buckets)
        </CardDescription>
      </CardHeader>
      <CardContent className="pt-4">
        {!hasData ? (
          <div className="flex h-48 flex-col items-center justify-center gap-2 text-muted-foreground">
            <Calendar className="size-8 text-muted-foreground/40" />
            <p className="text-sm">No hours-saved trend yet.</p>
          </div>
        ) : (
          <div className="h-48 w-full" data-testid="roi-trend-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={trend} margin={{ top: 8, right: 8, bottom: 0, left: -18 }}>
                <CartesianGrid
                  strokeDasharray="4 4"
                  className="stroke-border/40"
                  vertical={false}
                />
                <XAxis
                  dataKey="week"
                  tickFormatter={(d: string) => d.slice(5)}
                  tick={{ fontSize: 11 }}
                  className="fill-muted-foreground"
                  tickLine={false}
                  axisLine={false}
                  minTickGap={24}
                />
                <YAxis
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
                <Bar dataKey="hoursSaved" name="Hours saved" fill="#10b981" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
