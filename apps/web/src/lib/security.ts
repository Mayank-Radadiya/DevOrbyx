export type ViolationSeverity = "critical" | "strict" | "warning" | "info";

export interface GuardrailViolationLog {
  id: string;
  orgId: string;
  repoId: string | null;
  repoName: string;
  guardrailId: string | null;
  guardrailName: string;
  severity: ViolationSeverity;
  message: string;
  filePath?: string | null;
  lineNumber?: number | null;
  codeSnippet?: string | null;
  prNumber?: number | null;
  prUrl?: string | null;
  createdAt: string;
  remediationTask?: {
    id: string;
    status: string;
    prUrl?: string | null;
    prNumber?: number | null;
  } | null;
}

export interface NoisyRepoStat {
  repoId: string | null;
  repoName: string;
  count: number;
}

export interface SecurityOverviewStats {
  totalLast30Days: number;
  criticalViolations: number;
  warningViolations: number;
  infoViolations: number;
  topNoisyRepos: NoisyRepoStat[];
}

export interface SecurityFilters {
  severity: string; // "all" | "critical" | "strict" | "warning" | "info"
  repoId: string; // "all" | repo UUID or repo name
  guardrailId: string; // "all" | guardrail UUID or name
  page: number;
}

export interface SecurityRepoOption {
  id: string;
  fullName: string;
}

export interface SecurityGuardrailOption {
  id: string;
  name: string;
}

export const SECURITY_PAGE_SIZE = 20;

export const SEVERITY_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "all", label: "All Severities" },
  { value: "critical", label: "Critical" },
  { value: "warning", label: "Warning" },
  { value: "info", label: "Info" },
];

/**
 * Normalizes severity strings from various sources into standard display categories.
 */
export function normalizeSeverity(severity: string | null | undefined): ViolationSeverity {
  if (!severity) return "warning";
  const lower = severity.toLowerCase().trim();
  if (lower === "strict" || lower === "critical" || lower === "error" || lower === "blocker") {
    return "critical";
  }
  if (lower === "warning" || lower === "warn") {
    return "warning";
  }
  if (lower === "info" || lower === "notice") {
    return "info";
  }
  return "warning";
}

/**
 * Parses URL query parameters into a strongly-typed filter state with safe fallbacks.
 */
export function parseSecurityFilters(
  searchParams:
    | URLSearchParams
    | { get: (k: string) => string | null }
    | Record<string, string | string[] | undefined>
    | null
    | undefined
): SecurityFilters {
  const getParam = (key: string): string | null => {
    if (!searchParams) return null;
    if (typeof (searchParams as URLSearchParams).get === "function") {
      return (searchParams as URLSearchParams).get(key);
    }
    const val = (searchParams as Record<string, string | string[] | undefined>)[key];
    if (Array.isArray(val)) return val[0] ?? null;
    return val ?? null;
  };

  const rawSeverity = (getParam("severity") || getParam("level") || "all").trim().toLowerCase();
  const rawRepo = getParam("repoId") || getParam("repo_id") || getParam("repo") || "all";
  const rawGuardrail =
    getParam("guardrailId") || getParam("guardrail_id") || getParam("guardrail") || "all";
  const rawPage = getParam("page");

  const page = Math.max(1, Number.parseInt(rawPage || "1", 10) || 1);

  return {
    severity: rawSeverity || "all",
    repoId: rawRepo || "all",
    guardrailId: rawGuardrail || "all",
    page,
  };
}

/**
 * Builds the browser address bar path preserving updated query params for bookmarking.
 */
export function buildSecurityPath(orgSlug: string, filters: Partial<SecurityFilters>): string {
  const params = new URLSearchParams();

  if (filters.severity && filters.severity !== "all") {
    params.set("severity", filters.severity);
  }

  if (filters.repoId && filters.repoId !== "all") {
    params.set("repo", filters.repoId);
  }

  if (filters.guardrailId && filters.guardrailId !== "all") {
    params.set("guardrail", filters.guardrailId);
  }

  if (filters.page && filters.page > 1) {
    params.set("page", String(filters.page));
  }

  const query = params.toString();
  return `/dashboard/${orgSlug}/security${query ? `?${query}` : ""}`;
}

/**
 * Builds the backend REST API request URL for fetching filtered paginated logs.
 */
export function buildSecurityLogsRequestUrl(
  orgId: string,
  filters: Partial<SecurityFilters>,
  limit: number = SECURITY_PAGE_SIZE
): string {
  const params = new URLSearchParams();
  params.set("limit", String(limit));

  const page = filters.page || 1;
  const offset = (page - 1) * limit;
  params.set("offset", String(offset));
  params.set("page", String(page));

  if (filters.severity && filters.severity !== "all") {
    params.set("severity", filters.severity);
  }

  if (filters.repoId && filters.repoId !== "all") {
    params.set("repoId", filters.repoId);
  }

  if (filters.guardrailId && filters.guardrailId !== "all") {
    params.set("guardrailId", filters.guardrailId);
  }

  return `/api/orgs/${orgId}/guardrails/logs?${params.toString()}`;
}

/**
 * Computes aggregate summary metrics from a set of violation logs.
 */
export function computeSecurityStats(
  logs: GuardrailViolationLog[],
  allOrgLogs?: GuardrailViolationLog[]
): SecurityOverviewStats {
  const dataset = allOrgLogs || logs;
  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  let totalLast30Days = 0;
  let criticalViolations = 0;
  let warningViolations = 0;
  let infoViolations = 0;
  const repoCounts: Record<string, { repoId: string | null; repoName: string; count: number }> = {};

  for (const log of dataset) {
    const logDate = new Date(log.createdAt);
    const isLast30Days = isNaN(logDate.getTime()) || logDate >= thirtyDaysAgo;

    if (isLast30Days) {
      totalLast30Days++;
    }

    const norm = normalizeSeverity(log.severity);
    if (norm === "critical") criticalViolations++;
    else if (norm === "warning") warningViolations++;
    else if (norm === "info") infoViolations++;

    const repoKey = log.repoId || log.repoName || "Unknown Repository";
    if (!repoCounts[repoKey]) {
      repoCounts[repoKey] = {
        repoId: log.repoId || null,
        repoName: log.repoName || "Unknown Repository",
        count: 0,
      };
    }
    repoCounts[repoKey].count++;
  }

  const topNoisyRepos = Object.values(repoCounts)
    .sort((a, b) => b.count - a.count)
    .slice(0, 3);

  return {
    totalLast30Days,
    criticalViolations,
    warningViolations,
    infoViolations,
    topNoisyRepos,
  };
}
