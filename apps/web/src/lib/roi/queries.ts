import { and, desc, eq, isNull } from "drizzle-orm";
import { issues, readDb, repos, roiMetrics, runs } from "@/db";
import { isValidUuid } from "../rbac";
import {
  calculateDevHoursSaved,
  calculateMedianSeconds,
  calculateTimeToResolutionSeconds,
} from "./calculator";

export type RoiDifficulty = "easy" | "medium" | "hard" | "unknown";

export interface RoiPrRow {
  prId: string;
  repoName: string;
  prNumber: number;
  title: string;
  difficulty: RoiDifficulty;
  aiSeconds: number;
  baselineSeconds: number | null;
  hoursSaved: number | null;
  costUsd: number;
  mergedAt: string;
  hasSufficientBaseline: boolean;
}

export interface RoiWeeklyPoint {
  week: string;
  hoursSaved: number;
  count: number;
}

export interface RoiPrBreakdown {
  orgId: string;
  rows: RoiPrRow[];
  totalHoursSaved: number;
  totalCost: number;
  avgCostPerPr: number;
  weeklyTrend: RoiWeeklyPoint[];
  /** False when no merged AI PRs or no row has a usable baseline. */
  hasSufficientData: boolean;
}

function emptyBreakdown(orgId: string): RoiPrBreakdown {
  return {
    orgId,
    rows: [],
    totalHoursSaved: 0,
    totalCost: 0,
    avgCostPerPr: 0,
    weeklyTrend: [],
    hasSufficientData: false,
  };
}

export function toDifficulty(value: unknown): RoiDifficulty {
  if (value === "easy" || value === "medium" || value === "hard") return value;
  return "unknown";
}

/** Monday (UTC) bucket key `YYYY-MM-DD` for a merged-at timestamp. */
export function bucketWeekStart(iso: string): string {
  const d = new Date(iso);
  const day = (d.getUTCDay() + 6) % 7; // Mon=0
  d.setUTCDate(d.getUTCDate() - day);
  d.setUTCHours(0, 0, 0, 0);
  return d.toISOString().slice(0, 10);
}

/** Trailing `weeks` Monday buckets ending this week, zero-filled. */
export function backfillWeeklyTrend(points: RoiWeeklyPoint[], weeks = 8): RoiWeeklyPoint[] {
  const byWeek = new Map(points.map((p) => [p.week, p]));
  const out: RoiWeeklyPoint[] = [];
  const cursor = new Date(bucketWeekStart(new Date().toISOString()) + "T00:00:00.000Z");
  cursor.setUTCDate(cursor.getUTCDate() - (weeks - 1) * 7);
  for (let i = 0; i < weeks; i++) {
    const key = cursor.toISOString().slice(0, 10);
    out.push(byWeek.get(key) ?? { week: key, hoursSaved: 0, count: 0 });
    cursor.setUTCDate(cursor.getUTCDate() + 7);
  }
  return out;
}

/**
 * Median issue-creation → issue-close seconds for closed non-AI issues at one
 * difficulty in this org. Null when the cohort is empty. Non-AI = no linked
 * run row. Shared by the merge-time writer and the read path so both agree.
 */
export async function getBaselineMedianSeconds(
  orgId: string,
  difficulty: "easy" | "medium" | "hard"
): Promise<number | null> {
  const cohort = await readDb
    .select({
      createdAt: issues.createdAt,
      closedAt: issues.closedAt,
      aiTriage: issues.aiTriage,
    })
    .from(issues)
    .innerJoin(repos, eq(issues.repoId, repos.id))
    .leftJoin(runs, eq(runs.issueId, issues.id))
    .where(and(eq(repos.orgId, orgId), eq(issues.state, "closed"), isNull(runs.id)))
    .limit(500);
  const seconds = cohort
    .filter(
      (row) =>
        row.createdAt &&
        row.closedAt &&
        toDifficulty((row.aiTriage as { difficulty?: unknown } | null)?.difficulty) === difficulty
    )
    .map((row) => calculateTimeToResolutionSeconds(row.createdAt, row.closedAt as Date));
  return calculateMedianSeconds(seconds);
}

/**
 * Per-PR ROI breakdown for one org, read from persisted `roi_metrics` rows
 * (Task 197). All reads join `repos` and filter `repos.orgId` — never trust
 * a caller-supplied org id on the metric row itself.
 */
export async function getOrgRoiPrBreakdown({
  orgId,
  limit = 50,
}: {
  orgId: string;
  limit?: number;
}): Promise<RoiPrBreakdown> {
  if (!isValidUuid(orgId)) return emptyBreakdown(orgId);
  const rowLimit = Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), 100) : 50;

  // 1. Persisted ROI rows for this org (tenant-scoped via repos join).
  const metricRows = await readDb
    .select({
      prId: roiMetrics.id,
      prNumber: roiMetrics.prNumber,
      prTitle: roiMetrics.prTitle,
      mergedAt: roiMetrics.mergedAt,
      issueId: roiMetrics.issueId,
      aiCostUsd: roiMetrics.aiCostUsd,
      humanHoursSaved: roiMetrics.humanHoursSaved,
      repoName: repos.fullName,
      issueCreatedAt: issues.createdAt,
      aiTriage: issues.aiTriage,
    })
    .from(roiMetrics)
    .innerJoin(repos, eq(roiMetrics.repoId, repos.id))
    .leftJoin(issues, eq(roiMetrics.issueId, issues.id))
    .where(eq(repos.orgId, orgId))
    .orderBy(desc(roiMetrics.mergedAt))
    .limit(rowLimit);

  if (metricRows.length === 0) return emptyBreakdown(orgId);

  // 2. Baselines per difficulty present (usually 1 query, cached per call).
  const baselineCache = new Map<RoiDifficulty, number | null>();
  async function baselineFor(difficulty: RoiDifficulty): Promise<number | null> {
    if (difficulty === "unknown") return null;
    if (!baselineCache.has(difficulty)) {
      baselineCache.set(difficulty, await getBaselineMedianSeconds(orgId, difficulty));
    }
    return baselineCache.get(difficulty) ?? null;
  }

  // 3. Rows: persisted cost/savings win; fall back to live math when the row
  // predates a field (e.g. backfilled rows without hours saved).
  const rows: RoiPrRow[] = [];
  for (const m of metricRows) {
    if (!m.mergedAt) continue;
    const mergedAt = m.mergedAt as Date;
    const difficulty = toDifficulty((m.aiTriage as { difficulty?: unknown } | null)?.difficulty);
    const aiSeconds =
      m.issueCreatedAt != null ? calculateTimeToResolutionSeconds(m.issueCreatedAt, mergedAt) : 0;
    const baselineSeconds = await baselineFor(difficulty);
    const persistedHours = m.humanHoursSaved == null ? null : Number(m.humanHoursSaved);
    const hoursSaved = persistedHours ?? calculateDevHoursSaved(aiSeconds, baselineSeconds);
    rows.push({
      prId: m.prId,
      repoName: m.repoName ?? "Unknown",
      prNumber: m.prNumber,
      title: m.prTitle || `PR #${m.prNumber}`,
      difficulty,
      aiSeconds,
      baselineSeconds,
      hoursSaved,
      costUsd: Number(m.aiCostUsd) || 0,
      mergedAt: mergedAt instanceof Date ? mergedAt.toISOString() : String(mergedAt),
      hasSufficientBaseline: (persistedHours ?? hoursSaved) !== null,
    });
  }

  const billable = rows.filter((r) => r.hasSufficientBaseline);
  const totalHoursSaved =
    Math.round(billable.reduce((acc, r) => acc + (r.hoursSaved ?? 0), 0) * 100) / 100;
  const totalCost = Math.round(rows.reduce((acc, r) => acc + r.costUsd, 0) * 1e6) / 1e6;
  const avgCostPerPr = rows.length ? Math.round((totalCost / rows.length) * 1e6) / 1e6 : 0;

  const weeklyMap = new Map<string, RoiWeeklyPoint>();
  for (const r of billable) {
    const week = bucketWeekStart(r.mergedAt);
    const cur = weeklyMap.get(week) ?? { week, hoursSaved: 0, count: 0 };
    cur.hoursSaved = Math.round((cur.hoursSaved + (r.hoursSaved ?? 0)) * 100) / 100;
    cur.count += 1;
    weeklyMap.set(week, cur);
  }

  return {
    orgId,
    rows,
    totalHoursSaved,
    totalCost,
    avgCostPerPr,
    weeklyTrend: backfillWeeklyTrend([...weeklyMap.values()]),
    hasSufficientData: billable.length > 0,
  };
}
