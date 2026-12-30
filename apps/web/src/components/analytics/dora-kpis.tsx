import { Badge } from "@/components/ui/badge";
import { MetricStrip } from "./metric-strip";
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
  variant: "success" | "secondary" | "error" | "outline";
} {
  if (cfr <= 15) return { label: "Elite", variant: "success" };
  if (cfr <= 30) return { label: "High", variant: "secondary" };
  if (cfr <= 45) return { label: "Medium", variant: "outline" };
  return { label: "Low", variant: "error" };
}

function getMttrTier(mttrMinutes: number): {
  label: string;
  variant: "success" | "secondary" | "error" | "outline";
} {
  if (mttrMinutes <= 0) return { label: "N/A", variant: "outline" };
  if (mttrMinutes < 60) return { label: "Elite (<1h)", variant: "success" };
  if (mttrMinutes < 1440) return { label: "High (<1d)", variant: "secondary" };
  if (mttrMinutes < 10080) return { label: "Medium (<1w)", variant: "outline" };
  return { label: "Low (>1w)", variant: "error" };
}

function getDeployFrequencyTier(dailyFreq: number): {
  label: string;
  variant: "success" | "secondary" | "error" | "outline";
} {
  if (dailyFreq >= 1.0) return { label: "Elite (Multiple/day)", variant: "success" };
  if (dailyFreq >= 0.14) return { label: "High (Weekly+)", variant: "secondary" };
  if (dailyFreq >= 0.033) return { label: "Medium (Monthly+)", variant: "outline" };
  return { label: "Low", variant: "error" };
}

function getLeadTimeTier(medianMinutes?: number | null): {
  label: string;
  variant: "success" | "secondary" | "error" | "outline";
} {
  if (!medianMinutes || medianMinutes <= 0) return { label: "N/A", variant: "outline" };
  if (medianMinutes < 60) return { label: "Elite (<1h)", variant: "success" };
  if (medianMinutes < 10080) return { label: "High (<1w)", variant: "secondary" };
  if (medianMinutes < 43200) return { label: "Medium (<1mo)", variant: "outline" };
  return { label: "Low (>1mo)", variant: "error" };
}

/** Compares the four delivery measures before the incident evidence. */
export function DoraKpis({ summary, isLoading = false }: DoraKpisProps) {
  const cfrTier = summary.totalDeployments > 0 ? getCfrTier(summary.changeFailureRate) : null;
  const mttrTier = getMttrTier(summary.meanTimeToRecoveryMinutes);
  const freqTier = getDeployFrequencyTier(summary.dailyDeploymentFrequency);
  const leadTimeTier = getLeadTimeTier(summary.medianLeadTimeMinutes);

  return (
    <MetricStrip
      testId={isLoading ? "dora-kpis-loading" : "dora-kpis"}
      columns="sm:grid-cols-2 xl:grid-cols-4"
      loading={isLoading}
      metrics={[
        {
          label: "Deployment Frequency",
          valueTestId: "kpi-deployment-frequency",
          value: `${summary.dailyDeploymentFrequency > 0 ? summary.dailyDeploymentFrequency : 0}/day`,
          status: <Badge variant={freqTier.variant}>{freqTier.label}</Badge>,
          detail: `${summary.totalDeployments} production deploys in ${summary.days} days`,
        },
        {
          label: "Lead Time for Changes",
          valueTestId: "kpi-lead-time",
          value: formatMinutesHuman(summary.medianLeadTimeMinutes),
          status: <Badge variant={leadTimeTier.variant}>{leadTimeTier.label}</Badge>,
          detail: "Median time from PR open to merge",
        },
        {
          label: "Change Failure Rate",
          testId: "kpi-card-cfr",
          valueTestId: "kpi-change-failure-rate",
          value: cfrTier ? `${summary.changeFailureRate.toFixed(1)}%` : "—",
          status: cfrTier ? <Badge variant={cfrTier.variant}>{cfrTier.label}</Badge> : null,
          detail: cfrTier
            ? `${summary.failedDeployments} of ${summary.totalDeployments} deploys caused outages`
            : "No production deployments observed",
        },
        {
          label: "Mean Time to Recovery",
          testId: "kpi-card-mttr",
          valueTestId: "kpi-mttr",
          value: formatMinutesHuman(summary.meanTimeToRecoveryMinutes),
          status: <Badge variant={mttrTier.variant}>{mttrTier.label}</Badge>,
          detail: `Average across ${summary.resolvedIncidents} resolved incidents`,
        },
      ]}
    />
  );
}
