"use client";

import { useState, useTransition } from "react";
import { Calendar, RefreshCw, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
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
      {/* Time Range Filter Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-border/80 bg-card/60 p-3 shadow-xs">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Calendar className="size-4 text-primary" />
          <span>
            Aggregating DORA metrics across{" "}
            <strong className="font-medium text-foreground">all production environments</strong>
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
            title="Refresh DORA metrics"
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
            <p className="font-semibold">DORA Sync Error</p>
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

      {/* 1. Primary 4 DORA KPIs */}
      <DoraKpis summary={summary} isLoading={isLoading || isPending} />

      {/* 2. DORA Visual Charts */}
      <DoraCharts timeSeries={timeSeries} isLoading={isLoading || isPending} />

      {/* 3. Recent Incidents Mini-Table */}
      <RecentIncidentsTable incidents={recentIncidents} isLoading={isLoading || isPending} />
    </div>
  );
}
