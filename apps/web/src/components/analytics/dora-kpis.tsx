"use client";

import { Rocket, Clock, AlertTriangle, LifeBuoy } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { DoraMetricSummary } from "@/lib/dora";

export interface DoraKpisProps {
  summary: DoraMetricSummary;
  isLoading?: boolean;
}

/**
 * Format duration in minutes into a human-readable string (e.g. "45 mins", "2.5 hrs", "3 days").
 */
export function formatMinutesHuman(minutes?: number | null): string {
  if (!minutes || minutes <= 0) return "0 mins";
  if (minutes < 60) return `${Math.round(minutes)} mins`;
  if (minutes < 1440) {
    const hours = (minutes / 60).toFixed(1);
    return `${hours.endsWith(".0") ? hours.slice(0, -2) : hours} hrs`;
  }
  const days = (minutes / 1440).toFixed(1);
  return `${days.endsWith(".0") ? days.slice(0, -2) : days} days`;
}

/**
 * Returns DORA performance classification tier badge.
 */
function getCfrTier(cfr: number): {
  label: string;
  variant: "default" | "secondary" | "destructive" | "outline";
} {
  if (cfr <= 15) return { label: "Elite", variant: "default" };
  if (cfr <= 30) return { label: "High", variant: "secondary" };
  if (cfr <= 45) return { label: "Medium", variant: "outline" };
  return { label: "Low", variant: "destructive" };
}

function getMttrTier(mttrMinutes: number): {
  label: string;
  variant: "default" | "secondary" | "destructive" | "outline";
} {
  if (mttrMinutes <= 0) return { label: "N/A", variant: "outline" };
  if (mttrMinutes < 60) return { label: "Elite (<1h)", variant: "default" };
  if (mttrMinutes < 1440) return { label: "High (<1d)", variant: "secondary" };
  if (mttrMinutes < 10080) return { label: "Medium (<1w)", variant: "outline" };
  return { label: "Low (>1w)", variant: "destructive" };
}

function getDeployFrequencyTier(dailyFreq: number): {
  label: string;
  variant: "default" | "secondary" | "destructive" | "outline";
} {
  if (dailyFreq >= 1.0) return { label: "Elite (Multiple/day)", variant: "default" };
  if (dailyFreq >= 0.14) return { label: "High (Weekly+)", variant: "secondary" };
  if (dailyFreq >= 0.033) return { label: "Medium (Monthly+)", variant: "outline" };
  return { label: "Low", variant: "destructive" };
}

function getLeadTimeTier(medianMinutes?: number | null): {
  label: string;
  variant: "default" | "secondary" | "destructive" | "outline";
} {
  if (!medianMinutes || medianMinutes <= 0) return { label: "N/A", variant: "outline" };
  if (medianMinutes < 60) return { label: "Elite (<1h)", variant: "default" };
  if (medianMinutes < 10080) return { label: "High (<1w)", variant: "secondary" };
  if (medianMinutes < 43200) return { label: "Medium (<1mo)", variant: "outline" };
  return { label: "Low (>1mo)", variant: "destructive" };
}

export function DoraKpis({ summary, isLoading = false }: DoraKpisProps) {
  if (isLoading) {
    return (
      <div
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
        data-testid="dora-kpis-loading"
      >
        {[1, 2, 3, 4].map((i) => (
          <Card key={i} className="animate-pulse border-border/80 bg-card">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <div className="h-4 w-28 rounded bg-muted/60" />
              <div className="size-8 rounded-lg bg-muted/40" />
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="h-8 w-24 rounded bg-muted/60" />
              <div className="h-3 w-36 rounded bg-muted/40" />
            </CardContent>
          </Card>
        ))}
      </div>
    );
  }

  const cfrTier = getCfrTier(summary.changeFailureRate);
  const mttrTier = getMttrTier(summary.meanTimeToRecoveryMinutes);
  const freqTier = getDeployFrequencyTier(summary.dailyDeploymentFrequency);
  const leadTimeTier = getLeadTimeTier(summary.medianLeadTimeMinutes);

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4" data-testid="dora-kpis">
      {/* 1. Deployment Frequency */}
      <Card className="border-border/80 bg-card shadow-xs">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Deployment Frequency
          </CardTitle>
          <div className="flex size-8 items-center justify-center rounded-lg bg-blue-500/10 text-blue-500">
            <Rocket className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex items-baseline justify-between gap-2">
            <div
              className="text-2xl font-bold tracking-tight text-foreground"
              data-testid="kpi-deployment-frequency"
            >
              {summary.dailyDeploymentFrequency > 0
                ? `${summary.dailyDeploymentFrequency}/day`
                : "0/day"}
            </div>
            <Badge variant={freqTier.variant} className="text-[10px]">
              {freqTier.label}
            </Badge>
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            <strong className="text-foreground">{summary.totalDeployments}</strong> total production
            deploys in {summary.days}d
          </p>
        </CardContent>
      </Card>

      {/* 2. Lead Time for Changes */}
      <Card className="border-border/80 bg-card shadow-xs">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Lead Time for Changes
          </CardTitle>
          <div className="flex size-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-500">
            <Clock className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex items-baseline justify-between gap-2">
            <div
              className="text-2xl font-bold tracking-tight text-foreground"
              data-testid="kpi-lead-time"
            >
              {formatMinutesHuman(summary.medianLeadTimeMinutes)}
            </div>
            <Badge variant={leadTimeTier.variant} className="text-[10px]">
              {leadTimeTier.label}
            </Badge>
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">Median PR open-to-merge duration</p>
        </CardContent>
      </Card>

      {/* 3. Change Failure Rate (CFR) */}
      <Card className="border-border/80 bg-card shadow-xs" data-testid="kpi-card-cfr">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Change Failure Rate
          </CardTitle>
          <div className="flex size-8 items-center justify-center rounded-lg bg-amber-500/10 text-amber-500">
            <AlertTriangle className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex items-baseline justify-between gap-2">
            <div
              className="text-2xl font-bold tracking-tight text-foreground"
              data-testid="kpi-change-failure-rate"
            >
              {`${summary.changeFailureRate.toFixed(1)}%`}
            </div>
            <Badge variant={cfrTier.variant} className="text-[10px]">
              {cfrTier.label}
            </Badge>
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            <strong className="text-foreground">{summary.failedDeployments}</strong> of{" "}
            {summary.totalDeployments} deploys caused outages
          </p>
        </CardContent>
      </Card>

      {/* 4. Mean Time to Recovery (MTTR) */}
      <Card className="border-border/80 bg-card shadow-xs" data-testid="kpi-card-mttr">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-xs font-medium uppercase tracking-wider text-muted-foreground">
            Mean Time to Recovery
          </CardTitle>
          <div className="flex size-8 items-center justify-center rounded-lg bg-red-500/10 text-red-500">
            <LifeBuoy className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex items-baseline justify-between gap-2">
            <div
              className="text-2xl font-bold tracking-tight text-foreground"
              data-testid="kpi-mttr"
            >
              {formatMinutesHuman(summary.meanTimeToRecoveryMinutes)}
            </div>
            <Badge variant={mttrTier.variant} className="text-[10px]">
              {mttrTier.label}
            </Badge>
          </div>
          <p className="mt-1.5 text-xs text-muted-foreground">
            Avg restore time ({summary.resolvedIncidents} resolved incidents)
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
