"use client";

import { useState, useTransition } from "react";
import { AnalyticsControls, AnalyticsError } from "./analytics-controls";
import { Button } from "@/components/ui/button";
import { QualityKpis } from "./quality-kpis";
import { QualityCharts } from "./quality-charts";
import type { QualityMetricsSummary, QualityScatterPoint } from "@/lib/quality";

export interface QualityDashboardViewProps {
  orgId: string;
  initialSummary?: QualityMetricsSummary;
  initialScatter?: QualityScatterPoint[];
}

const EMPTY_SUMMARY: QualityMetricsSummary = {
  totalPRs: 0,
  avgPrSizeLines: 0,
  medianPrSizeLines: 0,
  avgReviewTimeMinutes: null,
  churnRatePercent: 0,
};

/** Renders workspace metrics with their existing filters and refresh behavior. */
export function QualityDashboardView({
  orgId,
  initialSummary,
  initialScatter = [],
}: QualityDashboardViewProps) {
  const [days, setDays] = useState<number>(30);
  const [includeBots, setIncludeBots] = useState<boolean>(false);
  const [summary, setSummary] = useState<QualityMetricsSummary>(initialSummary || EMPTY_SUMMARY);
  const [scatter, setScatter] = useState<QualityScatterPoint[]>(initialScatter);
  const [isLoading, setIsLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  const fetchQualityMetrics = async (selectedDays: number, bots: boolean) => {
    setIsLoading(true);
    setError(null);

    try {
      const res = await fetch(
        `/api/orgs/${orgId}/analytics/quality?days=${selectedDays}&includeBots=${bots}`
      );
      if (!res.ok) {
        throw new Error("Failed to load code quality metrics data");
      }

      const data = await res.json();
      setSummary(data.summary || { ...EMPTY_SUMMARY });
      setScatter(data.scatter || []);
    } catch (err: unknown) {
      const errorObj = err as { message?: string };
      setError(errorObj.message || "An unexpected error occurred while loading quality metrics.");
    } finally {
      setIsLoading(false);
    }
  };

  const handleRangeChange = (newDays: number) => {
    setDays(newDays);
    startTransition(() => {
      fetchQualityMetrics(newDays, includeBots);
    });
  };

  const handleBotsToggle = () => {
    const next = !includeBots;
    setIncludeBots(next);
    startTransition(() => {
      fetchQualityMetrics(days, next);
    });
  };

  return (
    <div className="space-y-6" data-testid="quality-dashboard-view">
      <AnalyticsControls
        days={days}
        busy={isLoading || isPending}
        context="Merged pull requests across all repositories"
        refreshLabel="Refresh code quality metrics"
        onRangeChange={handleRangeChange}
      >
        <Button
          variant={includeBots ? "default" : "outline"}
          size="sm"
          onClick={handleBotsToggle}
          disabled={isLoading || isPending}
          data-testid="bot-filter-toggle"
          aria-pressed={includeBots}
          className="min-h-(--target) font-medium forced-colors:aria-pressed:border-[Highlight]"
        >
          Include bot PRs
        </Button>
      </AnalyticsControls>

      {error && (
        <AnalyticsError
          title="Could not refresh code quality metrics"
          message={error}
          onRetry={() => fetchQualityMetrics(days, includeBots)}
        />
      )}

      <div className="space-y-6" aria-busy={isLoading || isPending}>
        <QualityKpis summary={summary} isLoading={isLoading || isPending} />

        <QualityCharts scatter={scatter} isLoading={isLoading || isPending} />
      </div>
    </div>
  );
}
