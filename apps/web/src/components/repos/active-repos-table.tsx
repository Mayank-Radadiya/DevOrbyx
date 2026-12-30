import Link from "next/link";
import { ArrowRight, ExternalLink, GitBranch, GitFork, Trash2 } from "lucide-react";
import type { Repo } from "@/db";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { GitHubIcon } from "./repo-connect-github-icon";
import { RepoConnectLoading } from "./repo-connect-loading";
import { RepoConnectStatusBadge } from "./repo-connect-status-badge";

export interface ActiveReposTableProps {
  repos: Repo[];
  isLoading: boolean;
  isConnected: boolean;
  canManage: boolean;
  orgSlug: string;
  onDisconnect: (repo: Repo) => void;
  searchQuery: string;
  availableCount?: number;
  onSwitchToAvailable?: () => void;
}

/** Lists activated repositories and their indexing status. */
export function ActiveReposTable({
  repos,
  isLoading,
  isConnected,
  canManage,
  orgSlug,
  onDisconnect,
  searchQuery,
  availableCount,
  onSwitchToAvailable,
}: ActiveReposTableProps) {
  if (isLoading) {
    return <RepoConnectLoading message="Loading repositories…" />;
  }

  if (repos.length === 0 && searchQuery) {
    return (
      <EmptyState
        data-testid="no-search-results-notice"
        title={<>No active repositories match &ldquo;{searchQuery}&rdquo;</>}
        description="Try adjusting your search terms or switch to the Available tab."
      />
    );
  }

  if (repos.length === 0) {
    return (
      <EmptyState
        data-testid="empty-active-repos"
        title={isConnected ? "No repositories activated" : "Connect GitHub to get started"}
        description={
          isConnected
            ? "Switch to the Available tab to activate your first repository for multi-agent ingestion."
            : "Grant access to your repositories to enable autonomous AST indexing and code triage."
        }
        action={
          isConnected &&
          (availableCount ?? 0) > 0 &&
          onSwitchToAvailable && (
            <Button
              onClick={onSwitchToAvailable}
              className="h-auto min-h-9 max-w-full py-1.5 whitespace-normal tabular-nums"
              data-testid="switch-to-available-btn"
            >
              <GitFork aria-hidden="true" />
              <span>{`View Available Repositories (${availableCount})`}</span>
              <ArrowRight aria-hidden="true" />
            </Button>
          )
        }
      />
    );
  }

  return (
    <table aria-label="Active repositories" className="w-full table-fixed text-left text-sm">
      <thead className="border-b border-hairline bg-surface text-caption text-muted-foreground">
        <tr>
          <th scope="col" className="py-2 ps-4 pe-2 font-medium sm:ps-6">
            Repository
          </th>
          <th scope="col" className="hidden w-36 px-2 py-2 font-medium @xl:table-cell">
            Branch
          </th>
          <th scope="col" className="w-26 px-2 py-2 font-medium">
            Status
          </th>
          {canManage && (
            <th scope="col" className="w-16 py-2 ps-2 pe-4 text-right font-medium sm:w-20 sm:pe-6">
              Action
            </th>
          )}
        </tr>
      </thead>
      <tbody className="divide-y divide-hairline">
        {repos.map((repo) => {
          const repoSlug = repo.fullName.split("/")[1] || repo.fullName;
          const isReady = repo.ingestionStatus === "ready";
          return (
            <tr
              key={repo.id}
              className="hover:bg-surface-hover"
              data-testid={`active-repo-row-${repo.id}`}
            >
              <td className="py-3 ps-4 pe-2 sm:ps-6">
                <div className="flex items-center gap-2">
                  <GitHubIcon className="hidden size-4 shrink-0 text-muted-foreground @sm:block" />
                  {isReady ? (
                    <Link
                      href={`/dashboard/${orgSlug}/repos/${repoSlug}`}
                      className="inline-flex min-w-0 items-center gap-1.5 rounded-sm font-medium text-primary underline underline-offset-4"
                      data-testid={`repo-link-${repo.id}`}
                    >
                      <span className="min-w-0 wrap-anywhere">{repo.fullName}</span>
                      <ExternalLink
                        aria-hidden="true"
                        className="hidden size-3 shrink-0 @md:block"
                      />
                    </Link>
                  ) : (
                    <span className="min-w-0 font-medium wrap-anywhere">{repo.fullName}</span>
                  )}
                </div>
              </td>
              <td className="hidden px-2 py-3 @xl:table-cell">
                <span className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
                  <GitBranch aria-hidden="true" className="size-3 shrink-0" />
                  <span className="min-w-0 wrap-anywhere">{repo.defaultBranch}</span>
                </span>
              </td>
              <td className="px-2 py-3">
                <RepoConnectStatusBadge status={repo.ingestionStatus} />
              </td>
              {canManage && (
                <td className="py-2 ps-2 pe-4 text-right sm:pe-6">
                  <Button
                    variant="destructive-outline"
                    size="icon"
                    className="min-h-(--target) min-w-(--target)"
                    onClick={() => onDisconnect(repo)}
                    title="Disconnect repository"
                    aria-label={`Disconnect ${repo.fullName}`}
                    data-testid={`disconnect-btn-${repo.id}`}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
