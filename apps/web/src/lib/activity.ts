import type { AiActionStatus, AiActionType } from "@/db";

export interface AiActionEntry {
  id: string;
  orgId?: string;
  repoId: string;
  /** Resolved via JOIN on repos; null when the repository has since been removed. */
  repoName: string | null;
  actionType: AiActionType;
  githubNumber: number;
  githubUrl: string;
  summary: string;
  status: AiActionStatus;
  createdAt: string;
}

export const AI_ACTIONS_PAGE_SIZE = 20;

export const ACTION_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "all", label: "All Actions" },
  { value: "pr_review", label: "PR Reviews" },
  { value: "issue_triage", label: "Issue Triage" },
];

export interface ActivityFilterState {
  page: number;
  repoId: string; // "all" or a repo uuid
  actionType: string; // "all" or an ai_action_type value
}

/** Badge variant + human label per AI action verdict. */
export const STATUS_BADGES: Record<
  AiActionStatus,
  { label: string; variant: "success" | "destructive" | "secondary" | "warning" }
> = {
  approved: { label: "Approved", variant: "success" },
  changes_requested: { label: "Changes Requested", variant: "destructive" },
  commented: { label: "Commented", variant: "secondary" },
  triaged: { label: "Triaged", variant: "secondary" },
  spam: { label: "Spam", variant: "warning" },
};

/**
 * Restricts github_url to plain https links on github.com. The ledger is
 * append-only, but if the database were ever poisoned this keeps the feed
 * from rendering javascript:/data: URLs or open-redirect targets.
 */
export function safeGithubUrl(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && parsed.hostname === "github.com"
      ? parsed.toString()
      : null;
  } catch {
    return null;
  }
}

/**
 * GET /api/orgs/[orgId]/ai-actions request URL for the given filters.
 * Mirrors the Task 81 contract: limit/offset pagination + optional
 * `repoId` and `action_type` enum filters.
 */
export function buildAiActionsRequestUrl(
  orgId: string,
  { page, repoId, actionType }: ActivityFilterState
): string {
  const params = new URLSearchParams({
    limit: String(AI_ACTIONS_PAGE_SIZE),
    offset: String((page - 1) * AI_ACTIONS_PAGE_SIZE),
  });
  if (repoId && repoId !== "all") params.set("repoId", repoId);
  if (actionType && actionType !== "all") params.set("action_type", actionType);
  return `/api/orgs/${orgId}/ai-actions?${params.toString()}`;
}

/**
 * Canonical activity-page URL for the given filter state. "all" filters and
 * page 1 are omitted so the unfiltered view keeps a clean URL.
 */
export function buildActivityPath(
  orgSlug: string,
  { page, repoId, actionType }: ActivityFilterState
): string {
  const params = new URLSearchParams();
  if (page > 1) params.set("page", String(page));
  if (repoId && repoId !== "all") params.set("repoId", repoId);
  if (actionType && actionType !== "all") params.set("type", actionType);
  const qs = params.toString();
  return `/dashboard/${orgSlug}/activity${qs ? `?${qs}` : ""}`;
}

/** Parses raw search-param values into validated filter state. */
export function parseActivityFilters(
  searchParams: Pick<URLSearchParams, "get">
): ActivityFilterState {
  const page = Math.max(1, Number.parseInt(String(searchParams.get("page") ?? "1"), 10) || 1);
  const repoId = searchParams.get("repoId") ?? "all";
  const actionType = searchParams.get("type") ?? "all";
  return { page, repoId, actionType };
}
