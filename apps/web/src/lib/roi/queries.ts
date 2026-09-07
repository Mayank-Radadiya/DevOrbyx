import { and, desc, eq, inArray } from "drizzle-orm";
import { issues, pullRequests, readDb, repos, runs } from "@/db";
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

function toDifficulty(value: unknown): RoiDifficulty {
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
 * Per-PR ROI breakdown for one org. All PR reads join `repos` and filter
 * `repos.orgId` — never trust a caller-supplied org id on the PR row itself.
 * Pure Task 197 math runs server-side; the UI consumes rows only.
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

  // 1. Merged AI-assisted PRs for this org (tenant-scoped via repos join).
  const aiPrs = await readDb
    .select({
      prId: pullRequests.id,
      prNumber: pullRequests.prNumber,
      title: pullRequests.title,
      mergedAt: pullRequests.mergedAt,
      prCreatedAt: pullRequests.createdAt,
      issueId: pullRequests.issueId,
      runId: pullRequests.runId,
      repoName: repos.fullName,
    })
    .from(pullRequests)
    .innerJoin(repos, eq(pullRequests.repoId, repos.id))
    .where(
      and(
        eq(repos.orgId, orgId),
        eq(pullRequests.merged, true),
        eq(pullRequests.isAiAssisted, true)
      )
    )
    .orderBy(desc(pullRequests.mergedAt))
    .limit(rowLimit);

  if (aiPrs.length === 0) return emptyBreakdown(orgId);

  // 2. Batch linked issues (createdAt + triage difficulty) and run costs.
  const issueIds = [...new Set(aiPrs.map((r) => r.issueId).filter((v): v is string => !!v))];
  const runIds = [...new Set(aiPrs.map((r) => r.runId).filter((v): v is string => !!v))];
  const [issueRows, runRows] = await Promise.all([
    issueIds.length
      ? readDb
          .select({ id: issues.id, createdAt: issues.createdAt, aiTriage: issues.aiTriage })
          .from(issues)
          .where(inArray(issues.id, issueIds))
      : [],
    runIds.length
      ? readDb
          .select({ id: runs.id, totalCost: runs.totalCost })
          .from(runs)
          .where(inArray(runs.id, runIds))
      : [],
  ]);
  const issueById = new Map(issueRows.map((r) => [r.id, r]));
  const costByRunId = new Map(runRows.map((r) => [r.id, Number(r.totalCost) || 0]));

  // 3. Baseline cohort: non-AI merged PRs + linked issue dates, grouped by difficulty.
  const baselinePrs = await readDb
    .select({
      mergedAt: pullRequests.mergedAt,
      issueId: pullRequests.issueId,
    })
    .from(pullRequests)
    .innerJoin(repos, eq(pullRequests.repoId, repos.id))
    .where(
      and(
        eq(repos.orgId, orgId),
        eq(pullRequests.merged, true),
        eq(pullRequests.isAiAssisted, false)
      )
    )
    .orderBy(desc(pullRequests.mergedAt))
    .limit(500);
  const baselineIssueIds = [
    ...new Set(baselinePrs.map((r) => r.issueId).filter((v): v is string => !!v)),
  ];
  const baselineIssues = baselineIssueIds.length
    ? await readDb
        .select({ id: issues.id, createdAt: issues.createdAt, aiTriage: issues.aiTriage })
        .from(issues)
        .where(inArray(issues.id, baselineIssueIds))
    : [];
  const baselineIssueById = new Map(baselineIssues.map((r) => [r.id, r]));
  const cohortByDifficulty = new Map<RoiDifficulty, number[]>([
    ["easy", []],
    ["medium", []],
    ["hard", []],
  ]);
  for (const pr of baselinePrs) {
    if (!pr.mergedAt || !pr.issueId) continue;
    const issue = baselineIssueById.get(pr.issueId);
    if (!issue?.createdAt) continue;
    const diff = toDifficulty((issue.aiTriage as { difficulty?: unknown } | null)?.difficulty);
    if (diff === "unknown") continue; // same-difficulty comparison only
    cohortByDifficulty
      .get(diff)
      ?.push(calculateTimeToResolutionSeconds(issue.createdAt, pr.mergedAt));
  }
  const medianByDifficulty = new Map<RoiDifficulty, number | null>([
    ["easy", calculateMedianSeconds(cohortByDifficulty.get("easy") ?? [])],
    ["medium", calculateMedianSeconds(cohortByDifficulty.get("medium") ?? [])],
    ["hard", calculateMedianSeconds(cohortByDifficulty.get("hard") ?? [])],
    ["unknown", null],
  ]);

  // 4. Per-PR rows via Task 197 math.
  const rows: RoiPrRow[] = aiPrs
    .filter((pr) => pr.mergedAt)
    .map((pr) => {
      const issue = pr.issueId ? issueById.get(pr.issueId) : undefined;
      const difficulty = toDifficulty(
        (issue?.aiTriage as { difficulty?: unknown } | null)?.difficulty
      );
      const startAt = issue?.createdAt ?? pr.prCreatedAt;
      const aiSeconds = startAt
        ? calculateTimeToResolutionSeconds(startAt, pr.mergedAt as Date)
        : 0;
      const baselineSeconds = medianByDifficulty.get(difficulty) ?? null;
      const hoursSaved = calculateDevHoursSaved(aiSeconds, baselineSeconds);
      return {
        prId: pr.prId,
        repoName: pr.repoName ?? "Unknown",
        prNumber: pr.prNumber,
        title: pr.title,
        difficulty,
        aiSeconds,
        baselineSeconds,
        hoursSaved,
        costUsd: (pr.runId ? costByRunId.get(pr.runId) : undefined) ?? 0,
        mergedAt:
          (pr.mergedAt as Date) instanceof Date
            ? (pr.mergedAt as Date).toISOString()
            : String(pr.mergedAt),
        hasSufficientBaseline: hoursSaved !== null,
      };
    });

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
