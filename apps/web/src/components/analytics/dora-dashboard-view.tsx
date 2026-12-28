"use client";

import { useState, useTransition } from "react";
import { AnalyticsControls, AnalyticsError } from "./analytics-controls";
import { DoraKpis } from "./dora-kpis";
import { DoraCharts } from "./dora-charts";
import { RecentIncidentsTable } from "./recent-incidents-table";
import type { DoraMetricSummary, DoraTimeSeriesPoint, DoraIncidentItem } from "@/lib/dora";

export interface DoraDashboardViewProps {
  orgId: string;
  orgSlug?: string;
  initialSummary?: DoraMetricSummary;
  initialTimeSeries?: DoraTimeSeriesPoint[];
  initialRecentIncidents?: DoraIncidentItem[];
}

/** Renders workspace metrics with their existing filters and refresh behavior. */
export function DoraDashboardView({
  orgId,
  orgSlug: _orgSlug,
  initialSummary,
  initialTimeSeries = [],
  initialRecentIncidents = [],
}: DoraDashboardViewProps) {
  const [days, setDays] = useState<number>(30);
  const [summary, setSummary] = useState<DoraMetricSummary>(
    initialSummary || {
      startDate: "",
      endDate: "",
      days: 30,
      totalDeployments: 0,
      avgDailyDeployments: 0,
      dailyDeploymentFrequency: 0,
      medianLeadTimeMinutes: 0,
      changeFailureRate: 0,
      failedDeployments: 0,
      meanTimeToRecoveryMinutes: 0,
      totalIncidents: 0,
      resolvedIncidents: 0,
      activeIncidents: 0,
    }
  );
  const [timeSeries, setTimeSeries] = useState<DoraTimeSeriesPoint[]>(initialTimeSeries);
  const [recentIncidents, setRecentIncidents] =
    useState<DoraIncidentItem[]>(initialRecentIncidents);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const fetchDoraMetrics = async (selectedDays: number) => {
    setIsLoading(true);
    setError(null);

    try {
      const res = await fetch(`/api/orgs/${orgId}/analytics/dora?days=${selectedDays}`);
      if (!res.ok) {
        throw new Error("Failed to load DORA metrics data");
      }

      const data = await res.json();
      setTimeSeries(data.timeSeries || []);
      setSummary(
        data.summary || {
          startDate: "",
          endDate: "",
          days: selectedDays,
          totalDeployments: 0,
          avgDailyDeployments: 0,
          dailyDeploymentFrequency: 0,
          medianLeadTimeMinutes: 0,
          changeFailureRate: 0,
          failedDeployments: 0,
          meanTimeToRecoveryMinutes: 0,
          totalIncidents: 0,
          resolvedIncidents: 0,
          activeIncidents: 0,
        }
      );
      setRecentIncidents(data.recentIncidents || []);
    } catch (err: unknown) {
      const errorObj = err as { message?: string };
      setError(errorObj.message || "An unexpected error occurred while loading DORA metrics.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleRangeChange = (newDays: number) => {
    setDays(newDays);
    startTransition(() => {
      fetchDoraMetrics(newDays);
    });
  };

  return (
    <div className="space-y-6" data-testid="dora-dashboard-view">
      <AnalyticsControls
        days={days}
        busy={isLoading || isPending}
        context="All production environments"
        refreshLabel="Refresh DORA metrics"
        onRangeChange={handleRangeChange}
      />

      {error && (
        <AnalyticsError
          title="Could not refresh DORA metrics"
          message={error}
          onRetry={() => handleRangeChange(days)}
        />
      )}

      <div className="space-y-6" aria-busy={isLoading || isPending}>
        {/* 1. Primary 4 DORA KPIs */}
        <DoraKpis summary={summary} isLoading={isLoading || isPending} />

        {/* 2. DORA Visual Charts */}
        <DoraCharts timeSeries={timeSeries} isLoading={isLoading || isPending} />

        {/* 3. Recent Incidents Mini-Table */}
        <RecentIncidentsTable incidents={recentIncidents} isLoading={isLoading || isPending} />
      </div>
    </div>
  );
}
