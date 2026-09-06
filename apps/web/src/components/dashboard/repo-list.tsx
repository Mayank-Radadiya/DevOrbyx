"use client";

import Link from "next/link";
import { RepoStatusBadge } from "@/components/repos/repo-status-badge";
import { cn } from "@/lib/utils";

export interface DashboardRepoItem {
  id: string;
  fullName: string;
  ingestionStatus: string;
}

export interface RepoListProps {
  repos: DashboardRepoItem[];
  slug?: string;
  className?: string;
}

/**
 * Dashboard repository list component.
 * Displays "Ingesting..." spinner/badge next to repos with status `pending` or `in_progress`,
 * and updates to "Ready" on completion.
 */
export function RepoList({ repos, slug, className }: RepoListProps) {
  if (!repos || repos.length === 0) {
    return (
      <div
        className="rounded-lg border border-dashed border-border/60 p-6 text-center text-sm text-muted-foreground"
        data-testid="repo-list-empty"
      >
        No repositories connected yet.
      </div>
    );
  }

  return (
    <div className={cn("space-y-2", className)} data-testid="dashboard-repo-list">
      {repos.map((repo) => {
        const href = slug ? `/dashboard/${slug}/repos/${repo.id}` : `/repos/${repo.id}`;
        return (
          <Link
            key={repo.id}
            href={href}
            className="flex items-center justify-between rounded-lg border border-border/60 px-3 py-2 transition-colors hover:bg-accent"
            data-testid={`repo-list-item-${repo.id}`}
          >
            <span className="truncate font-mono text-sm font-medium text-foreground">
              {repo.fullName}
            </span>
            <RepoStatusBadge status={repo.ingestionStatus} ingestingOnPending={true} />
          </Link>
        );
      })}
    </div>
  );
}
