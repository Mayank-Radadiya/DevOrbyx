/**
 * Task 197: Pure ROI math for AI-assisted merged PRs.
 *
 * Grounded in the org's own historical median time-to-resolution per triage
 * difficulty — never a flat assumed multiplier. The legacy 2.5h heuristic
 * lives in ../roi-analytics.ts for the throughput KPI card only (labeled as
 * such in the UI); per-PR savings always come from persisted roi_metrics rows
 * via ./queries.ts getOrgRoiPrBreakdown.
 */

export interface ComputeRoiMetricInput {
  issueCreatedAt: Date | string;
  prMergedAt: Date | string;
  /** Null when the org has no resolved non-AI issues at this difficulty yet. */
  historicalBaselineSeconds: number | null;
  costUsd: number | string;
}

export interface RoiMetricResult {
  timeToResolutionSeconds: number;
  historicalBaselineSeconds: number | null;
  devHoursSaved: number | null;
  costUsd: number;
  hasSufficientBaseline: boolean;
}

function toMs(value: Date | string): number {
  return value instanceof Date ? value.getTime() : new Date(value).getTime();
}

/** Exact issue-creation → PR-merge delta in whole seconds, clamped at 0. */
export function calculateTimeToResolutionSeconds(
  issueCreatedAt: Date | string,
  prMergedAt: Date | string
): number {
  const diffMs = toMs(prMergedAt) - toMs(issueCreatedAt);
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 0;
  return Math.floor(diffMs / 1000);
}

/** Median of per-issue resolution seconds; null when the cohort is empty. */
export function calculateMedianSeconds(values: number[]): number | null {
  const finite = values.filter((v) => Number.isFinite(v) && v >= 0);
  if (!finite.length) return null;
  const sorted = [...finite].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 !== 0) return sorted[mid];
  return Math.round(((sorted[mid - 1] + sorted[mid]) / 2) * 100) / 100;
}

/**
 * Hours saved = (historical median − AI resolution) / 3600, rounded to 2dp.
 * Null when there is no baseline yet; clamped to 0 when AI was slower.
 */
export function calculateDevHoursSaved(
  aiSeconds: number,
  historicalBaselineSeconds: number | null
): number | null {
  if (
    historicalBaselineSeconds === null ||
    !Number.isFinite(historicalBaselineSeconds) ||
    historicalBaselineSeconds <= 0
  ) {
    return null;
  }
  if (!Number.isFinite(aiSeconds) || aiSeconds < 0) return null;
  const hours = (historicalBaselineSeconds - aiSeconds) / 3600;
  return Math.round(Math.max(0, hours) * 100) / 100;
}

export function computeRoiMetric(input: ComputeRoiMetricInput): RoiMetricResult {
  const timeToResolutionSeconds = calculateTimeToResolutionSeconds(
    input.issueCreatedAt,
    input.prMergedAt
  );
  const costUsd = Number(input.costUsd) || 0;
  const devHoursSaved = calculateDevHoursSaved(
    timeToResolutionSeconds,
    input.historicalBaselineSeconds
  );
  return {
    timeToResolutionSeconds,
    historicalBaselineSeconds: input.historicalBaselineSeconds,
    devHoursSaved,
    costUsd,
    hasSufficientBaseline: devHoursSaved !== null,
  };
}
