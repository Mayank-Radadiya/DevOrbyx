import Link from "next/link";
import {
  ArrowRight,
  ExternalLink,
  FolderGit2,
  GitBranch,
  GitFork,
  Search,
  Trash2,
} from "lucide-react";
import type { Repo } from "@/db";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { RepoStatusBadge } from "./repo-status-badge";
import { GitHubIcon } from "./repo-connect-github-icon";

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
    return (
      <div className="flex items-center justify-center gap-3 py-16 text-zinc-500 dark:text-zinc-400">
        <Spinner className="size-4 text-blue-500" />
        <span className="font-sans text-xs">Loading repositories…</span>
      </div>
    );
  }

  if (repos.length === 0 && searchQuery) {
    return (
      <div className="py-16 text-center" data-testid="no-search-results-notice">
        <div className="mx-auto mb-3 flex size-10 items-center justify-center rounded-2xl border border-zinc-200/80 bg-zinc-100/60 dark:border-white/8 dark:bg-white/4">
          <Search className="size-4 text-zinc-400" />
        </div>
        <p className="font-sans text-sm font-medium text-zinc-900 dark:text-zinc-100">
          No active repositories match &ldquo;{searchQuery}&rdquo;
        </p>
        <p className="mt-1 font-sans text-xs text-zinc-500 dark:text-zinc-400">
          Try adjusting your search terms or switch to the Available tab.
        </p>
      </div>
    );
  }

  if (repos.length === 0) {
    return (
      <div className="py-16 text-center" data-testid="empty-active-repos">
        <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl border border-zinc-200/80 bg-linear-to-b from-white to-zinc-100 shadow-xs dark:border-white/10 dark:from-[#161926] dark:to-[#0e1019]">
          <FolderGit2 className="size-5 text-blue-500" />
        </div>
        <p className="font-sans text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          {isConnected ? "No repositories activated" : "Connect GitHub to get started"}
        </p>
        <p className="mt-1 font-sans text-xs text-zinc-500 dark:text-zinc-400 max-w-xs mx-auto leading-relaxed">
          {isConnected
            ? "Switch to the Available tab to activate your first repository for multi-agent ingestion."
            : "Grant access to your repositories to enable autonomous AST indexing and code triage."}
        </p>
        {isConnected && (availableCount ?? 0) > 0 && onSwitchToAvailable && (
          <div className="mt-4 flex justify-center">
            <Button
              size="sm"
              variant="default"
              onClick={onSwitchToAvailable}
              className="gap-1.5 rounded-xl font-medium"
              data-testid="switch-to-available-btn"
            >
              <GitFork className="size-3.5" />
              <span>{`View Available Repositories (${availableCount})`}</span>
              <ArrowRight className="size-3.5" />
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="divide-y divide-zinc-200/60 dark:divide-white/6">
      {/* Table Header */}
      <div className="grid grid-cols-[1fr_auto_auto_auto] sm:grid-cols-[1fr_150px_130px_90px] items-center gap-3 px-5 py-2.5 bg-zinc-50/60 dark:bg-white/2 text-[11px] font-mono font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
        <span>Repository</span>
        <span className="hidden sm:block">Branch</span>
        <span>Status</span>
        {canManage && <span className="text-right">Action</span>}
      </div>

      {/* Rows */}
      {repos.map((repo) => {
        const repoSlug = repo.fullName.split("/")[1] || repo.fullName;
        const isReady = repo.ingestionStatus === "ready";

        return (
          <div
            key={repo.id}
            className="grid grid-cols-[1fr_auto_auto_auto] sm:grid-cols-[1fr_150px_130px_90px] items-center gap-3 px-5 py-3 hover:bg-zinc-50/80 dark:hover:bg-white/3 transition-colors group"
            data-testid={`active-repo-row-${repo.id}`}
          >
            {/* Repo Identity */}
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 bg-white shadow-2xs group-hover:border-zinc-300 dark:border-white/8 dark:bg-[#161926] dark:group-hover:border-white/15 transition-colors">
                <GitHubIcon className="size-4 text-zinc-700 dark:text-zinc-300" />
              </div>
              {isReady ? (
                <Link
                  href={`/dashboard/${orgSlug}/repos/${repoSlug}`}
                  className="font-sans text-xs sm:text-sm font-medium text-zinc-900 hover:text-blue-600 dark:text-zinc-100 dark:hover:text-blue-400 transition-colors flex items-center gap-1.5 min-w-0 group-hover:underline underline-offset-4"
                  data-testid={`repo-link-${repo.id}`}
                >
                  <span className="truncate">{repo.fullName}</span>
                  <ExternalLink className="size-3 opacity-0 group-hover:opacity-60 shrink-0 transition-opacity" />
                </Link>
              ) : (
                <span className="font-sans text-xs sm:text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                  {repo.fullName}
                </span>
              )}
            </div>

            {/* Default Branch */}
            <div className="hidden sm:flex items-center gap-1 min-w-0">
              <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200/70 bg-zinc-100/70 px-2 py-0.5 font-mono text-[11px] text-zinc-600 dark:border-white/8 dark:bg-white/4 dark:text-zinc-400 max-w-full">
                <GitBranch className="size-3 shrink-0 text-zinc-400" />
                <span className="truncate">{repo.defaultBranch}</span>
              </span>
            </div>

            {/* Status Badge */}
            <div>
              <RepoStatusBadge status={repo.ingestionStatus} />
            </div>

            {/* Actions */}
            {canManage ? (
              <div className="flex justify-end">
                <Button
                  variant="ghost"
                  size="icon-sm"
                  onClick={() => onDisconnect(repo)}
                  className="opacity-0 group-hover:opacity-100 text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 dark:hover:text-red-400 transition-all rounded-lg"
                  title="Disconnect repository"
                  data-testid={`disconnect-btn-${repo.id}`}
                >
                  <Trash2 className="size-3.5" />
                  <span className="sr-only">Disconnect {repo.fullName}</span>
                </Button>
              </div>
            ) : (
              <div />
            )}
          </div>
        );
      })}
    </div>
  );
}
