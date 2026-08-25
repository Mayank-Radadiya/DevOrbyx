"use client";

import { useState, useTransition } from "react";
import { Calendar, RefreshCw, AlertCircle } from "lucide-react";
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
      {/* Time Range Filter Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-border/80 bg-card/60 p-3 shadow-xs">
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <Calendar className="size-4 text-primary" />
          <span>
            Aggregating merged PR metrics across{" "}
            <strong className="font-medium text-foreground">all repositories</strong>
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
            variant={includeBots ? "default" : "outline"}
            size="sm"
            onClick={handleBotsToggle}
            disabled={isLoading || isPending}
            data-testid="bot-filter-toggle"
            aria-pressed={includeBots}
            className="h-8 text-xs font-medium"
          >
            Include bot PRs
          </Button>

          <Button
            variant="ghost"
            size="icon"
            onClick={() => handleRangeChange(days)}
            disabled={isLoading || isPending}
            title="Refresh code quality metrics"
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
            <p className="font-semibold">Quality Metrics Error</p>
            <p className="text-xs text-red-400">{error}</p>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchQualityMetrics(days, includeBots)}
            className="text-xs h-7 border-red-500/30 text-red-400 hover:bg-red-500/20"
          >
            Retry
          </Button>
        </div>
      )}

      <QualityKpis summary={summary} isLoading={isLoading || isPending} />

      <QualityCharts scatter={scatter} isLoading={isLoading || isPending} />
    </div>
  );
}
