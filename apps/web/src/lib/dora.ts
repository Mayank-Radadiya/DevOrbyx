import { and, desc, eq, gte, lt } from "drizzle-orm";
import { readDb, deployments, leadTimes, incidents, repos } from "@/db";

export interface DoraTimeSeriesPoint {
  date: string;
  deployments: number;
  failedDeployments: number;
  changeFailureRate: number;
  medianLeadTimeMinutes: number | null;
  meanTimeToRecoveryMinutes: number;
  totalIncidents: number;
  resolvedIncidents: number;
}

export interface DoraMetricsSummary {
  startDate: string;
  endDate: string;
  days: number;
  totalDeployments: number;
  avgDailyDeployments: number;
  dailyDeploymentFrequency: number;
  medianLeadTimeMinutes: number | null;
  changeFailureRate: number;
  failedDeployments: number;
  meanTimeToRecoveryMinutes: number;
  totalIncidents: number;
  resolvedIncidents: number;
  activeIncidents: number;
}

export interface DoraIncidentItem {
  id: string;
  repoId: string;
  repoName: string;
  title: string;
  status: "investigating" | "identified" | "resolved";
  severity: "sev1" | "sev2" | "sev3";
  causedByDeploymentId: string | null;
  createdAt: string; // ISO string
  resolvedAt: string | null; // ISO string
  durationMinutes: number | null;
}

export interface DoraMetricsResult {
  timeSeries: DoraTimeSeriesPoint[];
  summary: DoraMetricsSummary;
  recentIncidents: DoraIncidentItem[];
}

export type DoraMetricSummary = DoraMetricsSummary;

export interface GetDoraMetricsParams {
  orgId: string;
  repoId?: string;
  startDate: Date | string;
  endDate: Date | string;
}

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Resolves a YYYY-MM-DD string into a UTC midnight Date.
 * Returns null when the input is malformed or not a real calendar date
 * (e.g. "2026-02-31"), so invalid ranges never silently shift days.
 */
export function parseUtcDate(dateStr: string): Date | null {
  if (!ISO_DATE_REGEX.test(dateStr)) {
    return null;
  }
  const parsed = new Date(`${dateStr}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== dateStr) {
    return null;
  }
  return parsed;
}

/**
 * Formats a UTC day bucket returned from Postgres into a YYYY-MM-DD string.
 */
export function formatUtcDay(value: unknown): string {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return String(value).slice(0, 10);
}

/**
 * Pure helper: Calculate Change Failure Rate (CFR) as a percentage.
 * Handles division by zero gracefully by returning 0.
 */
export function calculateCFR(
  failedDeploymentsCount: number,
  totalDeploymentsCount: number
): number {
  if (totalDeploymentsCount <= 0 || failedDeploymentsCount <= 0) {
    return 0;
  }
  const cfr = (failedDeploymentsCount / totalDeploymentsCount) * 100;
  return Number(cfr.toFixed(2));
}

/**
 * Pure helper: Calculate Mean Time to Recovery (MTTR) in minutes.
 * Handles empty list safely by returning 0.
 */
export function calculateMTTR(incidentDurationsMinutes: number[]): number {
  if (!incidentDurationsMinutes.length) {
    return 0;
  }
  const sum = incidentDurationsMinutes.reduce((acc, val) => acc + val, 0);
  const avg = sum / incidentDurationsMinutes.length;
  return Number(avg.toFixed(1));
}

/**
 * Pure helper: Calculate Lead Time in minutes between PR creation and merge.
 */
export function calculateLeadTimeMinutes(
  createdAt: Date | string,
  mergedAt: Date | string
): number {
  const start = new Date(createdAt).getTime();
  const end = new Date(mergedAt).getTime();
  const diffMs = end - start;
  return Math.max(0, Math.floor(diffMs / 60000));
}

/**
 * Pure helper: Calculate Incident duration in minutes from start to resolution.
 * Returns null if unresolved.
 */
export function calculateIncidentDurationMinutes(
  createdAt: Date | string,
  resolvedAt?: Date | string | null
): number | null {
  if (!resolvedAt) return null;
  const start = new Date(createdAt).getTime();
  const end = new Date(resolvedAt).getTime();
  const diffMs = end - start;
  return Math.max(0, Math.floor(diffMs / 60000));
}

/**
 * Pure helper: Calculate median of an array of numbers.
 */
export function calculateMedian(numbers: number[]): number {
  if (!numbers.length) return 0;
  const sorted = [...numbers].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 !== 0) {
    return sorted[mid];
  }
  return Number(((sorted[mid - 1] + sorted[mid]) / 2).toFixed(1));
}

/**
 * GET /api/orgs/[orgId]/analytics/dora core logic.
 *
 * Aggregates all four core DORA metrics across ALL repositories in an organization:
 * 1. Deployment Frequency: successful production deployments per day / average.
 * 2. Lead Time for Changes: median PR open→merge duration.
 * 3. Change Failure Rate (CFR): % of deployments causing incidents.
 * 4. Mean Time to Recovery (MTTR): average duration to resolve outages.
 */
export async function getDoraMetrics(
  orgIdOrParams: string | GetDoraMetricsParams,
  startStr?: string,
  endStr?: string,
  optionalRepoId?: string
): Promise<DoraMetricsResult> {
  let orgId: string;
  let repoId: string | undefined;
  let startDate: Date;
  let endDate: Date;
  let formattedStartStr: string;
  let formattedEndStr: string;

  if (typeof orgIdOrParams === "object") {
    orgId = orgIdOrParams.orgId;
    repoId = orgIdOrParams.repoId;
    if (typeof orgIdOrParams.startDate === "string") {
      startDate = parseUtcDate(orgIdOrParams.startDate) || new Date(orgIdOrParams.startDate);
      formattedStartStr = orgIdOrParams.startDate.slice(0, 10);
    } else {
      startDate = orgIdOrParams.startDate;
      formattedStartStr = startDate.toISOString().slice(0, 10);
    }
    if (typeof orgIdOrParams.endDate === "string") {
      endDate = parseUtcDate(orgIdOrParams.endDate) || new Date(orgIdOrParams.endDate);
      formattedEndStr = orgIdOrParams.endDate.slice(0, 10);
    } else {
      endDate = orgIdOrParams.endDate;
      formattedEndStr = endDate.toISOString().slice(0, 10);
    }
  } else {
    orgId = orgIdOrParams;
    repoId = optionalRepoId;
    formattedStartStr = startStr || new Date(Date.now() - 29 * 86400000).toISOString().slice(0, 10);
    formattedEndStr = endStr || new Date().toISOString().slice(0, 10);
    startDate = parseUtcDate(formattedStartStr) || new Date(`${formattedStartStr}T00:00:00.000Z`);
    endDate = parseUtcDate(formattedEndStr) || new Date(`${formattedEndStr}T23:59:59.999Z`);
  }

  // Normalize bounds in UTC
  const startUtc = new Date(startDate);
  startUtc.setUTCHours(0, 0, 0, 0);

  const endUtc = new Date(endDate);
  endUtc.setUTCHours(23, 59, 59, 999);

  const endExclusive = new Date(endUtc.getTime() + 1);

  const calendarDays = Math.max(
    1,
    Math.round((endExclusive.getTime() - startUtc.getTime()) / (24 * 60 * 60 * 1000))
  );

  // 1. Fetch deployments in range
  const deploymentConditions = [
    eq(repos.orgId, orgId),
    gte(deployments.deployedAt, startUtc),
    lt(deployments.deployedAt, endExclusive),
  ];
  if (repoId) {
    deploymentConditions.push(eq(deployments.repoId, repoId));
  }

  const deploymentRows = await readDb
    .select({
      id: deployments.id,
      repoId: deployments.repoId,
      environment: deployments.environment,
      deployedAt: deployments.deployedAt,
      commitSha: deployments.commitSha,
    })
    .from(deployments)
    .innerJoin(repos, eq(deployments.repoId, repos.id))
    .where(and(...deploymentConditions))
    .orderBy(desc(deployments.deployedAt));

  // 2. Fetch lead times in range
  const leadTimeConditions = [
    eq(repos.orgId, orgId),
    gte(leadTimes.mergedAt, startUtc),
    lt(leadTimes.mergedAt, endExclusive),
  ];
  if (repoId) {
    leadTimeConditions.push(eq(leadTimes.repoId, repoId));
  }

  const leadTimeRows = await readDb
    .select({
      id: leadTimes.id,
      repoId: leadTimes.repoId,
      prNumber: leadTimes.prNumber,
      leadTimeMinutes: leadTimes.leadTimeMinutes,
      mergedAt: leadTimes.mergedAt,
    })
    .from(leadTimes)
    .innerJoin(repos, eq(leadTimes.repoId, repos.id))
    .where(and(...leadTimeConditions));

  // 3. Fetch incidents in range
  const incidentConditions = [
    eq(repos.orgId, orgId),
    gte(incidents.createdAt, startUtc),
    lt(incidents.createdAt, endExclusive),
  ];
  if (repoId) {
    incidentConditions.push(eq(incidents.repoId, repoId));
  }

  const incidentRows = await readDb
    .select({
      id: incidents.id,
      repoId: incidents.repoId,
      repoName: repos.fullName,
      title: incidents.title,
      status: incidents.status,
      severity: incidents.severity,
      causedByDeploymentId: incidents.causedByDeploymentId,
      createdAt: incidents.createdAt,
      resolvedAt: incidents.resolvedAt,
    })
    .from(incidents)
    .innerJoin(repos, eq(incidents.repoId, repos.id))
    .where(and(...incidentConditions))
    .orderBy(desc(incidents.createdAt));

  // Fetch recent incidents list for the table (top 25)
  const recentIncidentConditions = [eq(repos.orgId, orgId)];
  if (repoId) {
    recentIncidentConditions.push(eq(incidents.repoId, repoId));
  }

  const recentIncidentRows = await readDb
    .select({
      id: incidents.id,
      repoId: incidents.repoId,
      repoName: repos.fullName,
      title: incidents.title,
      status: incidents.status,
      severity: incidents.severity,
      causedByDeploymentId: incidents.causedByDeploymentId,
      createdAt: incidents.createdAt,
      resolvedAt: incidents.resolvedAt,
    })
    .from(incidents)
    .innerJoin(repos, eq(incidents.repoId, repos.id))
    .where(and(...recentIncidentConditions))
    .orderBy(desc(incidents.createdAt))
    .limit(25);

  // 4. Correlate failed deployments for CFR calculation
  const causingDeploymentIds = new Set<string>();
  for (const inc of incidentRows) {
    if (inc.causedByDeploymentId) {
      causingDeploymentIds.add(inc.causedByDeploymentId);
    }
  }

  let failedDeploymentsCount = 0;
  for (const dep of deploymentRows) {
    if (causingDeploymentIds.has(dep.id)) {
      failedDeploymentsCount++;
    }
  }

  const totalDeployments = deploymentRows.length;
  const changeFailureRate = calculateCFR(failedDeploymentsCount, totalDeployments);

  // 5. Calculate MTTR
  const resolvedIncidentsList = incidentRows.filter(
    (inc) => inc.status === "resolved" || inc.resolvedAt !== null
  );

  const incidentDurations: number[] = [];
  for (const inc of resolvedIncidentsList) {
    const dur = calculateIncidentDurationMinutes(inc.createdAt, inc.resolvedAt);
    if (dur !== null) {
      incidentDurations.push(dur);
    }
  }

  const meanTimeToRecoveryMinutes = calculateMTTR(incidentDurations);

  // 6. Lead Time Median
  const leadTimeMinutesList = leadTimeRows.map((r) => r.leadTimeMinutes);
  const overallMedian = leadTimeMinutesList.length ? calculateMedian(leadTimeMinutesList) : null;

  // 7. Daily Deployment Frequency
  const avgDailyDeployments = Number((totalDeployments / calendarDays).toFixed(2));

  // 8. Build continuous Daily TimeSeries
  const dayMap = new Map<
    string,
    {
      deployments: number;
      failedDeployments: number;
      leadTimes: number[];
      incidentDurations: number[];
      totalIncidents: number;
      resolvedIncidents: number;
    }
  >();

  // Initialize all days in range with zeroed buckets
  const curr = new Date(startUtc);
  while (curr < endExclusive) {
    const key = curr.toISOString().slice(0, 10);
    dayMap.set(key, {
      deployments: 0,
      failedDeployments: 0,
      leadTimes: [],
      incidentDurations: [],
      totalIncidents: 0,
      resolvedIncidents: 0,
    });
    curr.setUTCDate(curr.getUTCDate() + 1);
  }

  // Populate deployments
  for (const dep of deploymentRows) {
    const dateKey = dep.deployedAt.toISOString().slice(0, 10);
    const bucket = dayMap.get(dateKey);
    if (bucket) {
      bucket.deployments++;
      if (causingDeploymentIds.has(dep.id)) {
        bucket.failedDeployments++;
      }
    }
  }

  // Populate lead times
  for (const lt of leadTimeRows) {
    const dateKey = lt.mergedAt.toISOString().slice(0, 10);
    const bucket = dayMap.get(dateKey);
    if (bucket) {
      bucket.leadTimes.push(lt.leadTimeMinutes);
    }
  }

  // Populate incidents
  for (const inc of incidentRows) {
    const dateKey = inc.createdAt.toISOString().slice(0, 10);
    const bucket = dayMap.get(dateKey);
    if (bucket) {
      bucket.totalIncidents++;
      if (inc.status === "resolved" || inc.resolvedAt !== null) {
        bucket.resolvedIncidents++;
        const dur = calculateIncidentDurationMinutes(inc.createdAt, inc.resolvedAt);
        if (dur !== null) {
          bucket.incidentDurations.push(dur);
        }
      }
    }
  }

  // Format time series array
  const timeSeries: DoraTimeSeriesPoint[] = Array.from(dayMap.entries()).map(([date, bucket]) => {
    return {
      date,
      deployments: bucket.deployments,
      failedDeployments: bucket.failedDeployments,
      changeFailureRate: calculateCFR(bucket.failedDeployments, bucket.deployments),
      medianLeadTimeMinutes: bucket.leadTimes.length ? calculateMedian(bucket.leadTimes) : null,
      meanTimeToRecoveryMinutes: calculateMTTR(bucket.incidentDurations),
      totalIncidents: bucket.totalIncidents,
      resolvedIncidents: bucket.resolvedIncidents,
    };
  });

  // Format recent incidents list
  const recentIncidents: DoraIncidentItem[] = recentIncidentRows.map((inc) => ({
    id: inc.id,
    repoId: inc.repoId,
    repoName: inc.repoName,
    title: inc.title,
    status: inc.status as "investigating" | "identified" | "resolved",
    severity: inc.severity as "sev1" | "sev2" | "sev3",
    causedByDeploymentId: inc.causedByDeploymentId,
    createdAt: inc.createdAt.toISOString(),
    resolvedAt: inc.resolvedAt ? inc.resolvedAt.toISOString() : null,
    durationMinutes: calculateIncidentDurationMinutes(inc.createdAt, inc.resolvedAt),
  }));

  const summary: DoraMetricsSummary = {
    startDate: formattedStartStr,
    endDate: formattedEndStr,
    days: calendarDays,
    totalDeployments,
    avgDailyDeployments,
    dailyDeploymentFrequency: avgDailyDeployments,
    medianLeadTimeMinutes: overallMedian,
    changeFailureRate,
    failedDeployments: failedDeploymentsCount,
    meanTimeToRecoveryMinutes,
    totalIncidents: incidentRows.length,
    resolvedIncidents: resolvedIncidentsList.length,
    activeIncidents: incidentRows.length - resolvedIncidentsList.length,
  };

  return {
    timeSeries,
    summary,
    recentIncidents,
  };
}
