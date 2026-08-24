/**
 * Task 103 companion — shared shape for repository daily metric rollups served by
 * GET /api/orgs/[orgId]/repos/[repoId]/metrics (mirrors the repo_metrics table).
 */
export interface RepoMetricPoint {
  /** UTC date, YYYY-MM-DD. */
  date: string;
  aiApprovalRate: number;
  totalPrReviews: number;
  approvedPrs?: number;
  totalGuardrailViolations: number;
  criticalViolations: number;
}

/** Accept either key so the UI survives minor API shape drift. */
export function parseMetricPoints(data: unknown): RepoMetricPoint[] {
  if (!data || typeof data !== "object") return [];
  const obj = data as { metrics?: unknown; timeSeries?: unknown };
  const rows = obj.metrics ?? obj.timeSeries;
  return Array.isArray(rows) ? (rows as RepoMetricPoint[]) : [];
}

/**
 * Fill missing calendar days with zeroed points so sparse rollups still plot
 * against a continuous date axis (edge case: cron skipped a night).
 */
export function fillDailyGaps(points: RepoMetricPoint[], days: number): RepoMetricPoint[] {
  const byDate = new Map(points.map((p) => [p.date, p]));
  const filled: RepoMetricPoint[] = [];
  const today = new Date();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(today);
    d.setUTCDate(d.getUTCDate() - i);
    const key = d.toISOString().split("T")[0];
    filled.push(
      byDate.get(key) ?? {
        date: key,
        aiApprovalRate: 0,
        totalPrReviews: 0,
        totalGuardrailViolations: 0,
        criticalViolations: 0,
      }
    );
  }
  return filled;
}

/** Human X-axis label, e.g. "Oct 12". */
export function formatDayLabel(isoDate: string): string {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

/** Full-date tooltip label, e.g. "Oct 12, 2026". */
export function formatDayTooltip(isoDate: string): string {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** KPI aggregates over the selected window — averages/sums only, no other math. */
export function summarizeMetrics(points: RepoMetricPoint[]) {
  const totalPrReviews = points.reduce((sum, p) => sum + p.totalPrReviews, 0);
  const criticalViolations = points.reduce((sum, p) => sum + p.criticalViolations, 0);
  const ratedDays = points.filter((p) => p.totalPrReviews > 0);
  const avgAiApprovalRate = ratedDays.length
    ? Math.round(ratedDays.reduce((sum, p) => sum + p.aiApprovalRate, 0) / ratedDays.length)
    : 0;
  return { avgAiApprovalRate, totalPrReviews, criticalViolations };
}
