import { and, eq, gte, lt } from "drizzle-orm";
import { readDb, codeMetrics, repos } from "@/db";
import { calculateMedian, parseUtcDate } from "@/lib/dora";

/**
 * PRs larger than this are outliers: excluded from the average PR size
 * (one 85k-line generated-code merge would otherwise dominate it), but
 * still counted in the median and totals.
 */
export const OUTLIER_PR_SIZE_THRESHOLD_LINES = 2000;

export interface CodeMetricRow {
  prNumber: number;
  linesAdded: number;
  linesDeleted: number;
  reviewDurationMinutes: number | null;
  isRevert: boolean;
}

export interface QualityMetricsSummary {
  totalPRs: number;
  avgPrSizeLines: number;
  medianPrSizeLines: number;
  avgReviewTimeMinutes: number | null;
  churnRatePercent: number;
}

export interface QualityScatterPoint {
  prNumber: number;
  sizeLines: number;
  reviewMinutes: number;
  isRevert: boolean;
}

export interface QualityMetricsResult {
  summary: QualityMetricsSummary;
  scatter: QualityScatterPoint[];
}

function average(numbers: number[]): number {
  if (!numbers.length) return 0;
  return numbers.reduce((acc, val) => acc + val, 0) / numbers.length;
}

/**
 * Pure aggregation over code_metrics rows. Self-merged PRs have a null
 * review duration and are excluded from the average review time while
 * still counting toward sizes, totals and churn.
 */
export function calculateQualityMetrics(rows: CodeMetricRow[]): QualityMetricsResult {
  const totalPRs = rows.length;
  if (totalPRs === 0) {
    return {
      summary: {
        totalPRs: 0,
        avgPrSizeLines: 0,
        medianPrSizeLines: 0,
        avgReviewTimeMinutes: null,
        churnRatePercent: 0,
      },
      scatter: [],
    };
  }

  const sizes = rows.map((r) => r.linesAdded + r.linesDeleted);
  const normalSizes = sizes.filter((size) => size <= OUTLIER_PR_SIZE_THRESHOLD_LINES);

  const reviewTimes = rows
    .map((r) => r.reviewDurationMinutes)
    .filter((minutes): minutes is number => minutes !== null);

  const revertCount = rows.filter((r) => r.isRevert).length;

  const summary: QualityMetricsSummary = {
    totalPRs,
    avgPrSizeLines: Math.round(average(normalSizes)),
    medianPrSizeLines: calculateMedian(sizes),
    avgReviewTimeMinutes: reviewTimes.length ? Math.round(average(reviewTimes)) : null,
    churnRatePercent: Math.round((revertCount / totalPRs) * 100),
  };

  const scatter: QualityScatterPoint[] = rows
    .filter(
      (r): r is CodeMetricRow & { reviewDurationMinutes: number } =>
        r.reviewDurationMinutes !== null
    )
    .map((r) => ({
      prNumber: r.prNumber,
      sizeLines: r.linesAdded + r.linesDeleted,
      reviewMinutes: r.reviewDurationMinutes,
      isRevert: r.isRevert,
    }));

  return { summary, scatter };
}

export interface GetQualityMetricsParams {
  orgId: string;
  startDate?: string;
  endDate?: string;
  includeBots?: boolean;
}

/**
 * Core logic for GET /api/orgs/[orgId]/analytics/quality.
 * Aggregates merged-PR size, review turnaround and revert churn across all
 * repos in an org. Bot PRs are excluded by default.
 */
export async function getQualityMetrics(
  params: GetQualityMetricsParams
): Promise<QualityMetricsResult & { includeBots: boolean }> {
  const startStr =
    params.startDate || new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
  const endStr = params.endDate || new Date().toISOString().slice(0, 10);
  const startDate = parseUtcDate(startStr) || new Date(`${startStr}T00:00:00.000Z`);
  startDate.setUTCHours(0, 0, 0, 0);
  const endDate = parseUtcDate(endStr) || new Date(endStr);
  endDate.setUTCHours(23, 59, 59, 999);
  const endExclusive = new Date(endDate.getTime() + 1);
  const includeBots = params.includeBots ?? false;

  const conditions = [
    eq(repos.orgId, params.orgId),
    gte(codeMetrics.createdAt, startDate),
    lt(codeMetrics.createdAt, endExclusive),
  ];
  if (!includeBots) {
    conditions.push(eq(codeMetrics.isBot, false));
  }

  const rows = await readDb
    .select({
      prNumber: codeMetrics.prNumber,
      linesAdded: codeMetrics.linesAdded,
      linesDeleted: codeMetrics.linesDeleted,
      reviewDurationMinutes: codeMetrics.reviewDurationMinutes,
      isRevert: codeMetrics.isRevert,
    })
    .from(codeMetrics)
    .innerJoin(repos, eq(codeMetrics.repoId, repos.id))
    .where(and(...conditions));

  return { ...calculateQualityMetrics(rows), includeBots };
}
