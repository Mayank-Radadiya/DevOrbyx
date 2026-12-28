"use client";

import { useState, useTransition } from "react";
import { AnalyticsControls, AnalyticsError } from "./analytics-controls";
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

/** Renders workspace metrics with their existing filters and refresh behavior. */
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
      <AnalyticsControls
        days={days}
        busy={isLoading || isPending}
        context="All active repositories"
        refreshLabel="Refresh analytics data"
        onRangeChange={handleRangeChange}
      />

      {error && (
        <AnalyticsError
          title="Could not refresh analytics"
          message={error}
          onRetry={() => handleRangeChange(days)}
        />
      )}

      <div className="space-y-6" aria-busy={isLoading || isPending}>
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
    </div>
  );
}
