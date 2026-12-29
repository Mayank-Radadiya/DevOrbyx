"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useRef, useState } from "react";
import { CalendarClock, RefreshCw } from "lucide-react";
import { Alert } from "@/components/ui/alert";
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
import { fillDailyGaps, parseMetricPoints, summarizeMetrics, type RepoMetricPoint } from "./types";

function PlotLoading({ testId }: { testId: string }) {
  return (
    <Skeleton
      data-testid={testId}
      aria-hidden="true"
      className="h-60 w-full motion-reduce:animate-none"
    />
  );
}

const ApprovalRateChart = dynamic(
  () => import("./approval-rate-chart").then((mod) => mod.ApprovalRateChart),
  {
    loading: () => <PlotLoading testId="chart-approval-rate" />,
  }
);
const ReviewVolumeChart = dynamic(
  () => import("./review-volume-chart").then((mod) => mod.ReviewVolumeChart),
  {
    loading: () => <PlotLoading testId="chart-review-volume" />,
  }
);
const SecurityTrendChart = dynamic(
  () => import("./security-trend-chart").then((mod) => mod.SecurityTrendChart),
  {
    loading: () => <PlotLoading testId="chart-security-trend" />,
  }
);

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
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-3">
        <div className="flex items-center gap-2 text-muted-foreground text-xs">
          <CalendarClock aria-hidden="true" className="size-4" />
          <span className="text-ui">Reporting window</span>
        </div>

        <div className="flex items-center gap-2" data-testid="time-range-selector">
          <Select value={days} onValueChange={(value) => setDays(value)} disabled={isLoading}>
            <SelectTrigger className="min-h-[var(--target)] w-40" aria-label="Time range">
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
            aria-label="Refresh analytics data"
            className="size-[var(--target)]"
          >
            <RefreshCw
              className={`size-3.5 ${isLoading ? "animate-spin text-primary motion-reduce:animate-none" : ""}`}
            />
          </Button>
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <Alert
          variant="destructive"
          className="flex flex-wrap items-center gap-3"
          data-testid="analytics-error"
        >
          <p className="flex-1">{error}</p>
          <Button variant="outline" size="sm" onClick={() => void fetchMetrics(days)}>
            Retry
          </Button>
        </Alert>
      )}

      {isLoading ? (
        <div role="status" aria-label="Loading repository analytics" className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-16 w-full rounded-lg motion-reduce:animate-none" />
            ))}
          </div>
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-72 w-full rounded-lg motion-reduce:animate-none" />
          ))}
        </div>
      ) : !hasData ? (
        /* Zero Data State */
        <Card variant="outline" data-testid="analytics-empty-state">
          <CardHeader className="items-center pb-2 pt-8 text-center">
            <CalendarClock aria-hidden="true" className="mx-auto size-5 text-text-muted" />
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
          <dl
            className="grid grid-cols-1 gap-4 border-b border-hairline pb-4 min-[28rem]:grid-cols-3"
            data-testid="repo-kpi-summary"
          >
            <div className="min-w-0 border-s border-hairline ps-3">
              <dt className="text-caption text-text-muted">Avg AI Approval Rate</dt>
              <dd className="text-title font-medium tabular-nums">{`${summary.avgAiApprovalRate}%`}</dd>
            </div>
            <div className="min-w-0 border-s border-hairline ps-3">
              <dt className="text-caption text-text-muted">Total AI PR Reviews</dt>
              <dd className="text-title font-medium tabular-nums">
                {summary.totalPrReviews.toLocaleString("en")}
              </dd>
            </div>
            <div className="min-w-0 border-s border-hairline ps-3">
              <dt className="text-caption text-text-muted">Critical Guardrail Violations</dt>
              <dd className="text-title font-medium tabular-nums">
                {summary.criticalViolations.toLocaleString("en")}
              </dd>
            </div>
          </dl>

          <Card variant="outline" className="min-w-0">
            <CardHeader className="px-4 pt-4 pb-2">
              <CardTitle className="text-base font-semibold">AI Approval Rate Trend</CardTitle>
              <CardDescription className="text-xs">
                Daily percentage of AI-reviewed pull requests approved
              </CardDescription>
            </CardHeader>
            <CardContent className="px-4 pt-2 pb-4">
              <ApprovalRateChart data={chartData} />
            </CardContent>
          </Card>

          <Card variant="outline" className="min-w-0">
            <CardHeader className="px-4 pt-4 pb-2">
              <CardTitle className="text-base font-semibold">Review Volume</CardTitle>
              <CardDescription className="text-xs">AI pull request reviews per day</CardDescription>
            </CardHeader>
            <CardContent className="px-4 pt-2 pb-4">
              <ReviewVolumeChart data={chartData} />
            </CardContent>
          </Card>

          <Card variant="outline" className="min-w-0">
            <CardHeader className="px-4 pt-4 pb-2">
              <CardTitle className="text-base font-semibold">Security Health</CardTitle>
              <CardDescription className="text-xs">
                Guardrail violations vs critical violations per day
              </CardDescription>
            </CardHeader>
            <CardContent className="px-4 pt-2 pb-4">
              <SecurityTrendChart data={chartData} />
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
