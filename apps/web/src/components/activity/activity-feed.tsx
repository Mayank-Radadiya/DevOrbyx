"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, GitPullRequest, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { ActivityCard } from "./activity-card";
import {
  ACTION_TYPE_OPTIONS,
  AI_ACTIONS_PAGE_SIZE,
  buildActivityPath,
  buildAiActionsRequestUrl,
  parseActivityFilters,
  type AiActionEntry,
} from "@/lib/activity";

export interface ActivityRepoOption {
  id: string;
  fullName: string;
}

interface ActivityFeedProps {
  orgId: string;
  orgSlug: string;
  repos: ActivityRepoOption[];
}

export function ActivityFeed({ orgId, orgSlug, repos }: ActivityFeedProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const filters = parseActivityFilters(searchParams);

  const [actions, setActions] = useState<AiActionEntry[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  // The URL query params are the single source of truth: changing a filter
  // pushes a new URL, which re-renders with new `filters` and refetches below.
  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError(null);
    fetch(buildAiActionsRequestUrl(orgId, filters))
      .then(async (res) => {
        if (!res.ok) throw new Error(`Request failed with status ${res.status}`);
        return res.json();
      })
      .then((json) => {
        if (cancelled) return;
        const rows = Array.isArray(json.actions)
          ? json.actions
          : Array.isArray(json.data)
            ? json.data
            : [];
        setActions(rows);
        setHasMore(Boolean(json.pagination?.hasMore));
        setTotal(Number(json.pagination?.total ?? 0));
      })
      .catch(() => {
        if (!cancelled) setError("Unable to load activity. Please try again.");
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- filters is derived from searchParams
  }, [orgId, filters.page, filters.repoId, filters.actionType, retryToken]);

  /** Pushes updated filter state into the URL; resets to page 1 on filter change. */
  const updateParams = useCallback(
    (updates: Partial<{ repoId: string; actionType: string; page: number }>) => {
      const next = { ...filters, ...updates };
      if (updates.repoId !== undefined || updates.actionType !== undefined) next.page = 1;
      router.push(buildActivityPath(orgSlug, next), { scroll: false });
    },
    [filters, orgSlug, router]
  );

  const hasActiveFilters = filters.repoId !== "all" || filters.actionType !== "all";

  return (
    <div className="space-y-4">
      {/* Filtering controls */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <Select value={filters.repoId} onValueChange={(value) => updateParams({ repoId: value })}>
          <SelectTrigger className="w-full sm:w-56" aria-label="Filter by repository">
            <SelectValue placeholder="All Repositories" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Repositories</SelectItem>
            {repos.map((repo) => (
              <SelectItem key={repo.id} value={repo.id}>
                {repo.fullName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select
          value={filters.actionType}
          onValueChange={(value) => updateParams({ actionType: value })}
        >
          <SelectTrigger className="w-full sm:w-44" aria-label="Filter by action type">
            <SelectValue placeholder="All Actions" />
          </SelectTrigger>
          <SelectContent>
            {ACTION_TYPE_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {/* Feed */}
      {error ? (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed py-12 text-center">
          <p className="text-muted-foreground text-sm">{error}</p>
          <Button variant="outline" size="sm" onClick={() => setRetryToken((t) => t + 1)}>
            Retry
          </Button>
        </div>
      ) : isLoading ? (
        <div className="flex flex-col items-center gap-2 py-12 text-center">
          <Loader2 className="text-muted-foreground size-5 animate-spin" />
          <span className="text-muted-foreground text-sm">Loading activity…</span>
        </div>
      ) : (actions ?? []).length === 0 ? (
        hasActiveFilters ? (
          <div className="flex flex-col items-center gap-1 rounded-lg border border-dashed py-12 text-center">
            <GitPullRequest className="text-muted-foreground/60 size-6" />
            <p className="text-muted-foreground text-sm">No actions match these filters.</p>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => router.push(`/dashboard/${orgSlug}/activity`, { scroll: false })}
            >
              Clear filters
            </Button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed py-14 text-center">
            <GitPullRequest className="text-muted-foreground/60 size-8" />
            <p className="font-medium text-foreground">No AI activity yet</p>
            <p className="max-w-md text-muted-foreground text-sm">
              Once your Project Brain reviews a pull request or triages an issue in one of this
              organization&apos;s repositories, its actions will appear here as a permanent history.
            </p>
          </div>
        )
      ) : (
        <div className="space-y-3">
          {(actions ?? []).map((action) => (
            <ActivityCard key={action.id} action={action} />
          ))}
        </div>
      )}

      {/* Pagination */}
      {!error && !isLoading && (actions?.length ?? 0) > 0 ? (
        <div className="flex items-center justify-between border-t border-border/60 pt-3">
          <span className="text-muted-foreground text-xs">
            Page {filters.page} · {total} total
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={filters.page <= 1 || isLoading}
              onClick={() => updateParams({ page: filters.page - 1 })}
            >
              <ChevronLeft className="size-4" />
              Previous
            </Button>
            <span className="hidden text-muted-foreground text-xs sm:inline">
              Showing up to {AI_ACTIONS_PAGE_SIZE} per page
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={!hasMore || isLoading}
              onClick={() => updateParams({ page: filters.page + 1 })}
            >
              Next
              <ChevronRight className="size-4" />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
