"use client";

import { useState, useTransition } from "react";
import { Calendar, RefreshCw, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OrgKpis, type AnalyticsSummary } from "./org-kpis";
import { MacroCharts, type MetricTimePoint } from "./macro-charts";
import {
  OrgLeaderboards,
  type TopRepoActiveItem,
  type TopRepoViolationItem,
} from "./org-leaderboards";

export interface AnalyticsDashboardViewProps {
  orgId: string;
  orgSlug: string;
  initialSummary?: AnalyticsSummary;
  initialTimeSeries?: MetricTimePoint[];
  initialMostActive?: TopRepoActiveItem[];
  initialMostViolations?: TopRepoViolationItem[];
}

export function AnalyticsDashboardView({
  orgId,
  orgSlug,
  initialSummary,
  initialTimeSeries = [],
  initialMostActive = [],
  initialMostViolations = [],
}: AnalyticsDashboardViewProps) {
  const [days, setDays] = useState<number>(30);
  const [summary, setSummary] = useState<AnalyticsSummary>(
    initialSummary || {
      days: 30,
      totalPrReviews: 0,
      approvedPrs: 0,
      overallAiApprovalRate: 0,
      totalGuardrailViolations: 0,
      criticalViolations: 0,
    }
  );
  const [timeSeries, setTimeSeries] = useState<MetricTimePoint[]>(initialTimeSeries);
  const [mostActive, setMostActive] = useState<TopRepoActiveItem[]>(initialMostActive);
  const [mostViolations, setMostViolations] =
    useState<TopRepoViolationItem[]>(initialMostViolations);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const fetchAnalytics = async (selectedDays: number) => {
    setIsLoading(true);
    setError(null);

    try {
      const [metricsRes, topReposRes] = await Promise.all([
        fetch(`/api/orgs/${orgId}/metrics?days=${selectedDays}`),
        fetch(`/api/orgs/${orgId}/metrics/top-repos?days=${selectedDays}`),
      ]);

      if (!metricsRes.ok || !topReposRes.ok) {
        throw new Error("Failed to load organization analytics data");
      }

      const metricsData = await metricsRes.json();
      const topReposData = await topReposRes.json();

      setTimeSeries(metricsData.timeSeries || metricsData.metrics || []);
      setSummary(
        metricsData.summary || {
          days: selectedDays,
          totalPrReviews: 0,
          approvedPrs: 0,
          overallAiApprovalRate: 0,
          totalGuardrailViolations: 0,
          criticalViolations: 0,
        }
      );
      setMostActive(topReposData.most_active || topReposData.mostActive || []);
      setMostViolations(topReposData.most_violations || topReposData.mostViolations || []);
    } catch (err: unknown) {
      const errorObj = err as { message?: string };
      setError(errorObj.message || "An unexpected error occurred while loading analytics.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleRangeChange = (newDays: number) => {
    setDays(newDays);
    startTransition(() => {
      fetchAnalytics(newDays);
    });
  };

  return (
    <div className="space-y-6" data-testid="org-analytics-dashboard">
      {/* Time Range Filter Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-border/80 bg-card/60 p-3 shadow-xs">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Calendar className="size-4 text-primary" />
          <span>
            Aggregating across{" "}
            <strong className="font-medium text-foreground">all active repositories</strong>
          </span>
        </div>

        <div className="flex items-center gap-2" data-testid="time-range-selector">
          {[
            { label: "7 Days", value: 7 },
            { label: "30 Days", value: 30 },
            { label: "90 Days", value: 90 },
          ].map((range) => (
            <Button
              key={range.value}
              variant={days === range.value ? "default" : "outline"}
              size="sm"
              onClick={() => handleRangeChange(range.value)}
              disabled={isLoading || isPending}
              data-testid={`time-range-btn-${range.value}`}
              className="h-8 text-xs font-medium"
            >
              {range.label}
            </Button>
          ))}

          <Button
            variant="ghost"
            size="icon"
            onClick={() => handleRangeChange(days)}
            disabled={isLoading || isPending}
            title="Refresh analytics data"
            className="size-8"
          >
            <RefreshCw
              className={`size-3.5 ${isLoading || isPending ? "animate-spin text-primary" : ""}`}
            />
          </Button>
        </div>
      </div>

      {/* Error Alert */}
      {error && (
        <div className="flex items-center gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-4 text-red-500 text-sm">
          <AlertCircle className="size-4 shrink-0" />
          <div className="flex-1">
            <p className="font-semibold">Analytics Sync Error</p>
            <p className="text-xs text-red-400">{error}</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => handleRangeChange(days)}
            className="text-xs h-7 border-red-500/30 text-red-400 hover:bg-red-500/20"
          >
            Retry
          </Button>
        </div>
      )}

      {/* Global KPIs */}
      <OrgKpis summary={summary} isLoading={isLoading || isPending} />

      {/* Macro Charts */}
      <MacroCharts timeSeries={timeSeries} isLoading={isLoading || isPending} />

      {/* Leaderboards */}
      <OrgLeaderboards
        orgSlug={orgSlug}
        mostActive={mostActive}
        mostViolations={mostViolations}
        isLoading={isLoading || isPending}
      />
    </div>
  );
}
