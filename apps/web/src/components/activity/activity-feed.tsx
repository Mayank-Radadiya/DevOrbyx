"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { ActivityCard } from "./activity-card";
import { ActivitySkeleton } from "./activity-skeleton";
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

/** Shows the paginated workspace activity feed with URL-driven filters. */
export function ActivityFeed({ orgId, orgSlug, repos }: ActivityFeedProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { page, repoId, actionType } = parseActivityFilters(searchParams);

  const [actions, setActions] = useState<AiActionEntry[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [total, setTotal] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  // The URL query params are the single source of truth: changing a filter
  // pushes a new URL, which re-renders with new filters and refetches below.
  useEffect(() => {
    let cancelled = false;
    setIsLoading(true);
    setError(null);
    fetch(buildAiActionsRequestUrl(orgId, { page, repoId, actionType }))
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
  }, [orgId, page, repoId, actionType, retryToken]);

  /** Pushes updated filter state into the URL; resets to page 1 on filter change. */
  const updateParams = useCallback(
    (updates: Partial<{ repoId: string; actionType: string; page: number }>) => {
      const next = { page, repoId, actionType, ...updates };
      if (updates.repoId !== undefined || updates.actionType !== undefined) next.page = 1;
      router.push(buildActivityPath(orgSlug, next), { scroll: false });
    },
    [page, repoId, actionType, orgSlug, router]
  );

  const hasActiveFilters = repoId !== "all" || actionType !== "all";

  return (
    <div className="space-y-6">
      <div role="group" aria-label="Activity filters" className="grid gap-3 sm:grid-cols-[minmax(0,16rem)_minmax(0,12rem)]">
        <Select value={repoId} onValueChange={(value) => updateParams({ repoId: value })}>
          <SelectTrigger
            className={cn(
              "min-w-0 motion-reduce:[&>svg]:transition-none",
              repoId !== "all" && "border-primary font-medium text-primary forced-colors:border-[Highlight]"
            )}
            aria-label="Filter by repository"
          >
            <SelectValue placeholder="All Repositories" />
          </SelectTrigger>
          <SelectContent className="wrap-anywhere motion-reduce:transition-none">
            <SelectItem value="all">All Repositories</SelectItem>
            {repos.map((repo) => (
              <SelectItem key={repo.id} value={repo.id}>
                {repo.fullName}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        <Select value={actionType} onValueChange={(value) => updateParams({ actionType: value })}>
          <SelectTrigger
            className={cn(
              "min-w-0 motion-reduce:[&>svg]:transition-none",
              actionType !== "all" && "border-primary font-medium text-primary forced-colors:border-[Highlight]"
            )}
            aria-label="Filter by action type"
          >
            <SelectValue placeholder="All Actions" />
          </SelectTrigger>
          <SelectContent className="wrap-anywhere motion-reduce:transition-none">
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
        <Alert variant="destructive" className="flex flex-wrap items-center justify-between gap-3">
          <AlertDescription>{error}</AlertDescription>
          <Button variant="outline" onClick={() => setRetryToken((t) => t + 1)}>
            Retry
          </Button>
        </Alert>
      ) : isLoading ? (
        <ActivitySkeleton />
      ) : (actions ?? []).length === 0 ? (
        hasActiveFilters ? (
          <EmptyState
            className="rounded-xl border border-hairline bg-panel"
            title="No actions match these filters."
            action={
              <Button
                variant="outline"
                onClick={() => router.push(`/dashboard/${orgSlug}/activity`, { scroll: false })}
              >
                Clear filters
              </Button>
            }
          />
        ) : (
          <EmptyState
            className="rounded-xl border border-hairline bg-panel"
            title="No AI activity yet"
            description="Pull request reviews and issue triage will appear here when the Project Brain acts on your repositories."
          />
        )
      ) : (
        <ul
          role="list"
          aria-label="Recent AI actions"
          className="divide-y divide-hairline rounded-xl border border-hairline bg-panel"
        >
          {(actions ?? []).map((action) => (
            <ActivityCard key={action.id} action={action} />
          ))}
        </ul>
      )}

      {/* Pagination */}
      {!error && !isLoading && (actions?.length ?? 0) > 0 ? (
        <nav
          aria-label="Activity pagination"
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 border-t border-border pt-4"
        >
          <span className="text-xs text-muted-foreground tabular-nums">
            Page {page} · {total} total
          </span>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              disabled={page <= 1 || isLoading}
              onClick={() => updateParams({ page: page - 1 })}
            >
              <ChevronLeft aria-hidden="true" className="size-4" />
              Previous
            </Button>
            <span className="hidden text-xs text-muted-foreground tabular-nums lg:inline">
              Showing up to {AI_ACTIONS_PAGE_SIZE} per page
            </span>
            <Button
              variant="outline"
              disabled={!hasMore || isLoading}
              onClick={() => updateParams({ page: page + 1 })}
            >
              Next
              <ChevronRight aria-hidden="true" className="size-4" />
            </Button>
          </div>
        </nav>
      ) : null}
    </div>
  );
}
