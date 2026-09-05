import { and, count, desc, eq, gte, ilike, inArray, notInArray, or } from "drizzle-orm";
import { readDb, orgs, users, repos, runs, aiActions, orgMemberships } from "@/db";
import type { RunStatusEnum } from "@/db";
import { getRedisClient } from "@/lib/rate-limit";
import { getTemporalClient, INGESTION_TASK_QUEUE } from "@/lib/temporal";

export interface PlatformKpiMetrics {
  totalUsers: number;
  totalOrgs: number;
  activeOrgs: number;
  totalRepos: number;
  syncedActiveRepos: number;
  totalAiActions: number;
  aiActionsBreakdown: {
    prReviews: number;
    issueTriages: number;
  };
  cachedAt: string;
  isStale: boolean;
  status: "healthy" | "degraded" | "unavailable";
  errorMessage?: string;
}

export interface PlatformActivityItem {
  id: string;
  type: "organization_created" | "user_registered";
  title: string;
  subtitle: string;
  avatarUrl?: string | null;
  badgeText: string;
  badgeVariant?: "default" | "secondary" | "outline" | "destructive";
  timestamp: Date;
  rawMetadata?: Record<string, unknown>;
}

export interface TemporalQueueMetrics {
  name: string;
  workflowType: string;
  runningCount: number;
  status: "idle" | "normal" | "backlogged";
}

export interface TemporalTelemetryData {
  isConnected: boolean;
  clusterAddress: string;
  status: "healthy" | "degraded" | "unreachable";
  activeQueues: {
    ingestion: TemporalQueueMetrics;
    prReview: TemporalQueueMetrics;
    issueTriage: TemporalQueueMetrics;
  };
  totalRunningWorkflows: number;
  latencyMs: number;
  lastChecked: Date;
  errorMessage?: string;
}

export interface AdminOrgSearchResult {
  id: string;
  name: string;
  slug: string;
  plan: string;
  onboardingCompleted: boolean;
  githubInstallationId: string | null;
  stripeCustomerId: string | null;
  repoCount: number;
  memberCount: number;
  aiActionsCount: number;
  createdAt: Date;
  updatedAt: Date;
}

const KPI_CACHE_KEY = "admin:telemetry:kpis";
const KPI_CACHE_TTL_SEC = 300; // 5 minutes
const DB_QUERY_TIMEOUT_MS = 5000; // 5 seconds strict timeout

// In-memory fallback cache
let inMemoryKpiCache: { data: PlatformKpiMetrics; expiresAt: number } | null = null;

/**
 * Resets the in-memory telemetry cache (used in unit tests).
 */
export function resetTelemetryCache(): void {
  inMemoryKpiCache = null;
}

/**
 * Executes a database operation with a strict timeout.
 * Fails closed/gracefully to prevent hanging admin layouts.
 */
async function withQueryTimeout<T>(
  promise: Promise<T>,
  timeoutMs = DB_QUERY_TIMEOUT_MS
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Query timed out (exceeded ${timeoutMs}ms)`)),
      timeoutMs
    );
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Queries raw aggregate counts directly from PostgreSQL via Drizzle ORM.
 */
async function fetchRawKpiMetrics(): Promise<PlatformKpiMetrics> {
  const [
    userCountRes,
    orgCountRes,
    repoCountRes,
    activeRepoCountRes,
    aiActionsCountRes,
    prReviewsCountRes,
    issueTriagesCountRes,
  ] = await Promise.all([
    readDb.select({ count: count() }).from(users),
    readDb.select({ count: count() }).from(orgs),
    readDb.select({ count: count() }).from(repos),
    readDb.select({ count: count() }).from(repos).where(eq(repos.isActive, true)),
    readDb.select({ count: count() }).from(aiActions),
    readDb.select({ count: count() }).from(aiActions).where(eq(aiActions.actionType, "pr_review")),
    readDb
      .select({ count: count() })
      .from(aiActions)
      .where(eq(aiActions.actionType, "issue_triage")),
  ]);

  const totalUsers = Number(userCountRes[0]?.count ?? 0);
  const totalOrgs = Number(orgCountRes[0]?.count ?? 0);
  const totalRepos = Number(repoCountRes[0]?.count ?? 0);
  const syncedActiveRepos = Number(activeRepoCountRes[0]?.count ?? 0);
  const totalAiActions = Number(aiActionsCountRes[0]?.count ?? 0);
  const prReviews = Number(prReviewsCountRes[0]?.count ?? 0);
  const issueTriages = Number(issueTriagesCountRes[0]?.count ?? 0);

  return {
    totalUsers,
    totalOrgs,
    activeOrgs: totalOrgs,
    totalRepos,
    syncedActiveRepos,
    totalAiActions,
    aiActionsBreakdown: {
      prReviews,
      issueTriages,
    },
    cachedAt: new Date().toISOString(),
    isStale: false,
    status: "healthy",
  };
}

/**
 * Fallback empty KPI state when database is unreachable or times out.
 */
export function getUnavailableKpiState(errorMessage = "Database Unavailable"): PlatformKpiMetrics {
  return {
    totalUsers: 0,
    totalOrgs: 0,
    activeOrgs: 0,
    totalRepos: 0,
    syncedActiveRepos: 0,
    totalAiActions: 0,
    aiActionsBreakdown: {
      prReviews: 0,
      issueTriages: 0,
    },
    cachedAt: new Date().toISOString(),
    isStale: true,
    status: "unavailable",
    errorMessage,
  };
}

/**
 * Retrieves aggregate platform KPIs with 5-minute Redis/in-memory caching
 * and a 5-second database query timeout guard.
 */
export async function getPlatformKpis(
  options: { forceFresh?: boolean } = {}
): Promise<PlatformKpiMetrics> {
  const now = Date.now();

  // 1. Check in-memory cache if fresh
  if (!options.forceFresh && inMemoryKpiCache && inMemoryKpiCache.expiresAt > now) {
    return { ...inMemoryKpiCache.data, isStale: false };
  }

  // 2. Check Redis cache
  const redis = getRedisClient();
  if (!options.forceFresh && redis) {
    try {
      const cached = await redis.get(KPI_CACHE_KEY);
      if (cached) {
        const parsed = JSON.parse(cached) as PlatformKpiMetrics;
        inMemoryKpiCache = { data: parsed, expiresAt: now + 30_000 }; // 30s local memory bridge
        return { ...parsed, isStale: false };
      }
    } catch {
      // Redis fail-open: continue to fetch directly
    }
  }

  // 3. Fetch from DB with timeout guard
  try {
    const freshKpis = await withQueryTimeout(fetchRawKpiMetrics(), DB_QUERY_TIMEOUT_MS);

    // Save to memory cache
    inMemoryKpiCache = {
      data: freshKpis,
      expiresAt: now + KPI_CACHE_TTL_SEC * 1000,
    };

    // Save to Redis if available
    if (redis) {
      try {
        await redis.set(KPI_CACHE_KEY, JSON.stringify(freshKpis), "EX", KPI_CACHE_TTL_SEC);
      } catch {
        // Suppress Redis write failure
      }
    }

    return freshKpis;
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : "Database timeout or query error";
    console.error("[Admin Telemetry] Failed to fetch KPIs:", errorMsg);

    // If we have any stale in-memory cache, serve it marked as stale
    if (inMemoryKpiCache) {
      return {
        ...inMemoryKpiCache.data,
        isStale: true,
        status: "degraded",
        errorMessage: errorMsg,
      };
    }

    return getUnavailableKpiState(errorMsg);
  }
}

/**
 * Fetches the unified 50 most recent platform activities (created organizations and registered users).
 */
export async function getRecentPlatformActivity(limit = 50): Promise<PlatformActivityItem[]> {
  try {
    const [recentOrgs, recentUsers] = await withQueryTimeout(
      Promise.all([
        readDb
          .select({
            id: orgs.id,
            name: orgs.name,
            slug: orgs.slug,
            plan: orgs.plan,
            onboardingCompleted: orgs.onboardingCompleted,
            createdAt: orgs.createdAt,
          })
          .from(orgs)
          .orderBy(desc(orgs.createdAt))
          .limit(limit),
        readDb
          .select({
            id: users.id,
            githubUsername: users.githubUsername,
            email: users.email,
            avatarUrl: users.avatarUrl,
            isSuperAdmin: users.isSuperAdmin,
            createdAt: users.createdAt,
          })
          .from(users)
          .orderBy(desc(users.createdAt))
          .limit(limit),
      ]),
      DB_QUERY_TIMEOUT_MS
    );

    const items: PlatformActivityItem[] = [
      ...recentOrgs.map((o): PlatformActivityItem => ({
        id: `org-${o.id}`,
        type: "organization_created",
        title: o.name,
        subtitle: `slug: ${o.slug} • plan: ${o.plan ?? "free"}`,
        badgeText: (o.plan ?? "free").toUpperCase(),
        badgeVariant:
          o.plan === "enterprise" ? "default" : o.plan === "pro" ? "secondary" : "outline",
        timestamp: new Date(o.createdAt),
        rawMetadata: {
          orgId: o.id,
          slug: o.slug,
          plan: o.plan,
          onboardingCompleted: o.onboardingCompleted,
        },
      })),
      ...recentUsers.map((u): PlatformActivityItem => ({
        id: `user-${u.id}`,
        type: "user_registered",
        title: u.githubUsername,
        subtitle: u.email ?? u.githubUsername,
        avatarUrl: u.avatarUrl,
        badgeText: u.isSuperAdmin ? "SUPER ADMIN" : "DEVELOPER",
        badgeVariant: u.isSuperAdmin ? "default" : "secondary",
        timestamp: new Date(u.createdAt),
        rawMetadata: {
          userId: u.id,
          githubUsername: u.githubUsername,
          email: u.email,
          isSuperAdmin: u.isSuperAdmin,
        },
      })),
    ];

    // Sort newest first and slice to limit
    return items.sort((a, b) => b.timestamp.getTime() - a.timestamp.getTime()).slice(0, limit);
  } catch (error) {
    console.error("[Admin Telemetry] Failed to fetch activity feed:", error);
    return [];
  }
}

// Custom mock provider for testing Temporal telemetry
let mockTemporalTelemetry: TemporalTelemetryData | null = null;

export function setMockTemporalTelemetryForTesting(mock: TemporalTelemetryData | null): void {
  mockTemporalTelemetry = mock;
}

/**
 * Fetches real-time status and running workflow counts from Temporal.
 * Fails safely if Temporal is offline or unreachable.
 */
export async function getTemporalTelemetry(): Promise<TemporalTelemetryData> {
  if (mockTemporalTelemetry) {
    return mockTemporalTelemetry;
  }

  const startTime = Date.now();
  const address = process.env.TEMPORAL_ADDRESS || "localhost:7233";

  // If in test environment without an active temporal cluster, provide safe default offline/test report
  if (process.env.NODE_ENV === "test" && !process.env.TEST_WITH_TEMPORAL) {
    return {
      isConnected: true,
      clusterAddress: address,
      status: "healthy",
      activeQueues: {
        ingestion: {
          name: INGESTION_TASK_QUEUE,
          workflowType: "RepoIngestionWorkflow",
          runningCount: 0,
          status: "idle",
        },
        prReview: {
          name: INGESTION_TASK_QUEUE,
          workflowType: "PRReviewWorkflow",
          runningCount: 0,
          status: "idle",
        },
        issueTriage: {
          name: INGESTION_TASK_QUEUE,
          workflowType: "IssueTriageWorkflow",
          runningCount: 0,
          status: "idle",
        },
      },
      totalRunningWorkflows: 0,
      latencyMs: 1,
      lastChecked: new Date(),
    };
  }

  try {
    const client = await withQueryTimeout(getTemporalClient(), 2000);

    // Query workflow execution counts via Temporal WorkflowService if available
    let ingestionRunning = 0;
    let prReviewRunning = 0;
    let issueTriageRunning = 0;

    try {
      const ws = client.workflowService;
      if (ws && typeof ws.countWorkflowExecutions === "function") {
        const [ingestRes, prRes, triageRes] = await Promise.all([
          ws.countWorkflowExecutions({
            namespace: "default",
            query:
              "ExecutionStatus='Running' AND (WorkflowType='RepoIngestionWorkflow' OR WorkflowType='IncrementalIngestWorkflow')",
          }),
          ws.countWorkflowExecutions({
            namespace: "default",
            query:
              "ExecutionStatus='Running' AND (WorkflowType='PRReviewWorkflow' OR WorkflowType='AIPRReviewWorkflow')",
          }),
          ws.countWorkflowExecutions({
            namespace: "default",
            query: "ExecutionStatus='Running' AND WorkflowType='IssueTriageWorkflow'",
          }),
        ]);

        ingestionRunning = Number(ingestRes?.count ?? 0);
        prReviewRunning = Number(prRes?.count ?? 0);
        issueTriageRunning = Number(triageRes?.count ?? 0);
      }
    } catch {
      // If countWorkflowExecutions query is not supported by backend version, fallback cleanly
    }

    const latencyMs = Math.max(1, Date.now() - startTime);
    const totalRunning = ingestionRunning + prReviewRunning + issueTriageRunning;

    return {
      isConnected: true,
      clusterAddress: address,
      status: totalRunning > 50 ? "degraded" : "healthy",
      activeQueues: {
        ingestion: {
          name: INGESTION_TASK_QUEUE,
          workflowType: "RepoIngestionWorkflow",
          runningCount: ingestionRunning,
          status: ingestionRunning > 20 ? "backlogged" : ingestionRunning > 0 ? "normal" : "idle",
        },
        prReview: {
          name: INGESTION_TASK_QUEUE,
          workflowType: "PRReviewWorkflow",
          runningCount: prReviewRunning,
          status: prReviewRunning > 20 ? "backlogged" : prReviewRunning > 0 ? "normal" : "idle",
        },
        issueTriage: {
          name: INGESTION_TASK_QUEUE,
          workflowType: "IssueTriageWorkflow",
          runningCount: issueTriageRunning,
          status:
            issueTriageRunning > 20 ? "backlogged" : issueTriageRunning > 0 ? "normal" : "idle",
        },
      },
      totalRunningWorkflows: totalRunning,
      latencyMs,
      lastChecked: new Date(),
    };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : "Temporal cluster connection error";
    return {
      isConnected: false,
      clusterAddress: address,
      status: "unreachable",
      activeQueues: {
        ingestion: {
          name: INGESTION_TASK_QUEUE,
          workflowType: "RepoIngestionWorkflow",
          runningCount: 0,
          status: "idle",
        },
        prReview: {
          name: INGESTION_TASK_QUEUE,
          workflowType: "PRReviewWorkflow",
          runningCount: 0,
          status: "idle",
        },
        issueTriage: {
          name: INGESTION_TASK_QUEUE,
          workflowType: "IssueTriageWorkflow",
          runningCount: 0,
          status: "idle",
        },
      },
      totalRunningWorkflows: 0,
      latencyMs: Date.now() - startTime,
      lastChecked: new Date(),
      errorMessage: errorMsg,
    };
  }
}

/**
 * Searches organizations by name or slug and aggregates their setup metadata.
 */
export async function searchOrganizations(
  query: string,
  limit = 25
): Promise<AdminOrgSearchResult[]> {
  const cleanQuery = query.trim();
  if (!cleanQuery) {
    return [];
  }

  try {
    const matchedOrgs = await readDb
      .select({
        id: orgs.id,
        name: orgs.name,
        slug: orgs.slug,
        plan: orgs.plan,
        onboardingCompleted: orgs.onboardingCompleted,
        githubInstallationId: orgs.githubInstallationId,
        stripeCustomerId: orgs.stripeCustomerId,
        createdAt: orgs.createdAt,
        updatedAt: orgs.updatedAt,
      })
      .from(orgs)
      .where(or(ilike(orgs.slug, `%${cleanQuery}%`), ilike(orgs.name, `%${cleanQuery}%`)))
      .orderBy(desc(orgs.createdAt))
      .limit(limit);

    if (matchedOrgs.length === 0) {
      return [];
    }

    // Fetch counts for matching orgs in parallel
    const results = await Promise.all(
      matchedOrgs.map(async (org) => {
        const [repoCountRes, memberCountRes, aiActionsCountRes] = await Promise.all([
          readDb.select({ count: count() }).from(repos).where(eq(repos.orgId, org.id)),
          readDb
            .select({ count: count() })
            .from(orgMemberships)
            .where(eq(orgMemberships.orgId, org.id)),
          readDb.select({ count: count() }).from(aiActions).where(eq(aiActions.orgId, org.id)),
        ]);

        return {
          id: org.id,
          name: org.name,
          slug: org.slug,
          plan: org.plan ?? "free",
          onboardingCompleted: org.onboardingCompleted ?? false,
          githubInstallationId: org.githubInstallationId,
          stripeCustomerId: org.stripeCustomerId,
          repoCount: Number(repoCountRes[0]?.count ?? 0),
          memberCount: Number(memberCountRes[0]?.count ?? 0),
          aiActionsCount: Number(aiActionsCountRes[0]?.count ?? 0),
          createdAt: new Date(org.createdAt),
          updatedAt: new Date(org.updatedAt),
        };
      })
    );

    return results;
  } catch (error) {
    console.error("[Admin Telemetry] Organization search failed:", error);
    return [];
  }
}

/**
 * Task 156: cross-tenant operations overview (intentionally breaks tenant
 * isolation — every consumer must be gated by requireSuperAdmin).
 *
 * Active = any run status except the two terminal states below, so failed /
 * approval-blocked runs stay visible to ops. All lists capped at
 * OPS_PAGE_LIMIT (Top-100 most recent) so the page loads instantly.
 */
export const OPS_PAGE_LIMIT = 100;

const TERMINAL_RUN_STATUSES: RunStatusEnum[] = ["completed", "cancelled"];
const FAILED_RUN_STATUSES: RunStatusEnum[] = ["test_failed", "auto_rejected"];

export interface OpsActiveRun {
  id: string;
  status: string;
  repoId: string;
  repoFullName: string | null;
  orgSlug: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface OpsRepoRow {
  id: string;
  fullName: string;
  orgSlug: string | null;
  ingestionStatus: string;
  isActive: boolean;
  updatedAt: Date;
}

export interface OpsOverview {
  activeRunsCount: number;
  totalActiveRepos: number;
  errorRate24h: number;
  failedRuns24h: number;
  totalRuns24h: number;
  activeRuns: OpsActiveRun[];
  repos: OpsRepoRow[];
  isStale: boolean;
  status: "healthy" | "degraded" | "unavailable";
  errorMessage?: string;
}

export function getUnavailableOpsState(errorMessage = "Database Unavailable"): OpsOverview {
  return {
    activeRunsCount: 0,
    totalActiveRepos: 0,
    errorRate24h: 0,
    failedRuns24h: 0,
    totalRuns24h: 0,
    activeRuns: [],
    repos: [],
    isStale: true,
    status: "unavailable",
    errorMessage,
  };
}

export async function getOpsOverview(limit = OPS_PAGE_LIMIT): Promise<OpsOverview> {
  const safeLimit = Math.min(Math.max(Math.floor(limit) || OPS_PAGE_LIMIT, 1), OPS_PAGE_LIMIT);

  try {
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [activeRunsCountRes, activeReposRes, failed24Res, total24Res, activeRunsRows, repoRows] =
      await withQueryTimeout(
        Promise.all([
          readDb
            .select({ count: count() })
            .from(runs)
            .where(notInArray(runs.status, TERMINAL_RUN_STATUSES)),
          readDb.select({ count: count() }).from(repos).where(eq(repos.isActive, true)),
          readDb
            .select({ count: count() })
            .from(runs)
            .where(and(gte(runs.createdAt, dayAgo), inArray(runs.status, FAILED_RUN_STATUSES))),
          readDb.select({ count: count() }).from(runs).where(gte(runs.createdAt, dayAgo)),
          readDb
            .select({
              id: runs.id,
              status: runs.status,
              repoId: runs.repoId,
              createdAt: runs.createdAt,
              updatedAt: runs.updatedAt,
              repoFullName: repos.fullName,
              orgSlug: orgs.slug,
            })
            .from(runs)
            .leftJoin(repos, eq(runs.repoId, repos.id))
            .leftJoin(orgs, eq(repos.orgId, orgs.id))
            .where(notInArray(runs.status, TERMINAL_RUN_STATUSES))
            .orderBy(desc(runs.updatedAt))
            .limit(safeLimit),
          readDb
            .select({
              id: repos.id,
              fullName: repos.fullName,
              ingestionStatus: repos.ingestionStatus,
              isActive: repos.isActive,
              updatedAt: repos.updatedAt,
              orgSlug: orgs.slug,
            })
            .from(repos)
            .leftJoin(orgs, eq(repos.orgId, orgs.id))
            .orderBy(desc(repos.updatedAt))
            .limit(safeLimit),
        ]),
        DB_QUERY_TIMEOUT_MS
      );

    const failedRuns24h = Number(failed24Res[0]?.count ?? 0);
    const totalRuns24h = Number(total24Res[0]?.count ?? 0);

    return {
      activeRunsCount: Number(activeRunsCountRes[0]?.count ?? 0),
      totalActiveRepos: Number(activeReposRes[0]?.count ?? 0),
      errorRate24h: totalRuns24h > 0 ? failedRuns24h / totalRuns24h : 0,
      failedRuns24h,
      totalRuns24h,
      activeRuns: activeRunsRows.map((r) => ({
        id: r.id,
        status: r.status,
        repoId: r.repoId,
        repoFullName: r.repoFullName,
        orgSlug: r.orgSlug,
        createdAt: new Date(r.createdAt),
        updatedAt: new Date(r.updatedAt),
      })),
      repos: repoRows.map((r) => ({
        id: r.id,
        fullName: r.fullName,
        orgSlug: r.orgSlug,
        ingestionStatus: r.ingestionStatus,
        isActive: r.isActive,
        updatedAt: new Date(r.updatedAt),
      })),
      isStale: false,
      status: "healthy",
    };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : "Database timeout or query error";
    console.error("[Admin Telemetry] Failed to fetch ops overview:", errorMsg);
    return getUnavailableOpsState(errorMsg);
  }
}
