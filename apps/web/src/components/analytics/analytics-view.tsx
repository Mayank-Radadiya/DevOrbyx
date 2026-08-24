"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, CalendarClock, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { KpiSummary } from "./kpi-summary";
import { ApprovalRateChart } from "./approval-rate-chart";
import { ReviewVolumeChart } from "./review-volume-chart";
import { SecurityTrendChart } from "./security-trend-chart";
import { fillDailyGaps, parseMetricPoints, summarizeMetrics, type RepoMetricPoint } from "./types";

const TIME_RANGES = [
  { label: "Last 7 Days", value: "7" },
  { label: "Last 30 Days", value: "30" },
  { label: "Last 90 Days", value: "90" },
];

interface AnalyticsViewProps {
  orgId: string;
  repoId: string;
  /** Server-rendered rollups; skips the initial client fetch when present. */
  initialPoints?: RepoMetricPoint[] | null;
}

/**
 * Task 103 — repository analytics dashboard. Fetches daily rollups from the
 * repo metrics API; the time-range filter refetches with ?days=N.
 */
export function AnalyticsView({ orgId, repoId, initialPoints = null }: AnalyticsViewProps) {
  const [days, setDays] = useState("30");
  const [points, setPoints] = useState<RepoMetricPoint[] | null>(initialPoints);
  const [isLoading, setIsLoading] = useState(initialPoints == null);
  const [error, setError] = useState<string | null>(null);
  const skipInitialFetch = useRef(initialPoints != null);

  const fetchMetrics = useCallback(
    async (selectedDays: string) => {
      setIsLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/metrics?days=${selectedDays}`);
        if (!res.ok) throw new Error("Failed to load repository metrics");
        setPoints(parseMetricPoints(await res.json()));
      } catch (err: unknown) {
        const errorObj = err as { message?: string };
        setError(errorObj.message || "An unexpected error occurred while loading analytics.");
      } finally {
        setIsLoading(false);
      }
    },
    [orgId, repoId]
  );

  useEffect(() => {
    if (skipInitialFetch.current) {
      skipInitialFetch.current = false;
      return;
    }
    void fetchMetrics(days);
  }, [fetchMetrics, days]);

  const hasData = points != null && points.length > 0;
  const chartData = hasData ? fillDailyGaps(points, Number(days)) : [];
  const summary = summarizeMetrics(chartData);

  return (
    <div className="space-y-6" data-testid="repo-analytics-dashboard">
      {/* Time Range Filter */}
      <div className="flex flex-col gap-3 rounded-lg border border-border/80 bg-card/60 p-3 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-2 text-muted-foreground text-xs">
          <CalendarClock className="size-4 text-primary" />
          <span>Daily rollups for this repository over the selected window</span>
        </div>

        <div className="flex items-center gap-2" data-testid="time-range-selector">
          <Select value={days} onValueChange={(value) => setDays(value)} disabled={isLoading}>
            <SelectTrigger className="h-8 w-40 text-xs" aria-label="Time range">
              <SelectValue placeholder="Select range" />
            </SelectTrigger>
            <SelectContent>
              {TIME_RANGES.map((range) => (
                <SelectItem key={range.value} value={range.value}>
                  {range.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => void fetchMetrics(days)}
            disabled={isLoading}
            title="Refresh analytics data"
            className="size-8"
          >
            <RefreshCw className={`size-3.5 ${isLoading ? "animate-spin text-primary" : ""}`} />
          </Button>
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <div
          className="flex items-center gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-red-500 text-sm"
          data-testid="analytics-error"
        >
          <AlertCircle className="size-4 shrink-0" />
          <p className="flex-1">{error}</p>
          <Button variant="outline" size="sm" onClick={() => void fetchMetrics(days)}>
            Retry
          </Button>
        </div>
      )}

      {isLoading ? (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-28 w-full rounded-lg" />
            ))}
          </div>
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-72 w-full rounded-lg" />
          ))}
        </div>
      ) : !hasData ? (
        /* Zero Data State */
        <Card
          className="border-dashed border-border/80 bg-card/60 shadow-xs"
          data-testid="analytics-empty-state"
        >
          <CardHeader className="items-center pb-2 pt-8 text-center">
            <CalendarClock className="mx-auto size-10 text-muted-foreground/40" />
            <CardTitle className="text-base">Not enough data yet</CardTitle>
            <CardDescription className="mx-auto max-w-md">
              Check back tomorrow after the AI processes some pull requests. Daily metrics appear
              here once reviews and guardrail checks start rolling in.
            </CardDescription>
          </CardHeader>
          <CardContent className="pb-8" />
        </Card>
      ) : (
        <>
          <KpiSummary
            avgAiApprovalRate={summary.avgAiApprovalRate}
            totalPrReviews={summary.totalPrReviews}
            criticalViolations={summary.criticalViolations}
          />

          <Card className="border-border/80 bg-card shadow-xs">
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-semibold">AI Approval Rate Trend</CardTitle>
              <CardDescription className="text-xs">
                Daily percentage of AI-reviewed pull requests approved
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-2">
              <ApprovalRateChart data={chartData} />
            </CardContent>
          </Card>

          <Card className="border-border/80 bg-card shadow-xs">
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-semibold">Review Volume</CardTitle>
              <CardDescription className="text-xs">AI pull request reviews per day</CardDescription>
            </CardHeader>
            <CardContent className="pt-2">
              <ReviewVolumeChart data={chartData} />
            </CardContent>
          </Card>

          <Card className="border-border/80 bg-card shadow-xs">
            <CardHeader className="pb-2">
              <CardTitle className="text-base font-semibold">Security Health</CardTitle>
              <CardDescription className="text-xs">
                Guardrail violations vs critical violations per day
              </CardDescription>
            </CardHeader>
            <CardContent className="pt-2">
              <SecurityTrendChart data={chartData} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
