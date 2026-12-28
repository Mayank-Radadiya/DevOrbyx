import {
  AlertCircle,
  ArrowUpRight,
  CheckCircle2,
  GitBranch,
  GitFork,
  Plus,
  Search,
} from "lucide-react";
import type { AvailableRepo } from "@/lib/validations/repo";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

export interface AvailableReposTableProps {
  repos: AvailableRepo[];
  isLoading: boolean;
  canManage: boolean;
  availableError: string | null;
  unactivatedCount: number;
  activatingRepoId: number | string | null;
  searchQuery: string;
  onActivate: (repo: AvailableRepo) => void;
  onRetry: () => void;
  activeCount?: number;
  connectGitHubUrl?: string;
}

/** Lists available GitHub repositories and their activation actions. */
export function AvailableReposTable({
  repos,
  isLoading,
  canManage,
  availableError,
  unactivatedCount,
  activatingRepoId,
  searchQuery,
  onActivate,
  onRetry,
  activeCount,
  connectGitHubUrl,
}: AvailableReposTableProps) {
  if (!canManage) {
    return (
      <div className="flex items-start gap-3 px-6 py-6 text-xs text-zinc-500 dark:text-zinc-400">
        <AlertCircle className="size-4 shrink-0 mt-0.5 text-amber-500" />
        <span>
          You have viewer/contributor access. Only organization Maintainers and Owners can activate
          new repositories.
        </span>
      </div>
    );
  }

  if (availableError) {
    return (
      <div className="flex items-center justify-between gap-4 mx-6 my-6 rounded-2xl border border-red-500/25 bg-red-50/60 p-4 text-xs text-red-700 dark:border-red-500/20 dark:bg-red-950/30 dark:text-red-300">
        <div className="flex items-center gap-2">
          <AlertCircle className="size-4 text-red-500 shrink-0" />
          <span>{availableError}</span>
        </div>
        <Button
          variant="outline"
          size="xs"
          onClick={onRetry}
          className="border-red-500/30 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/40 shrink-0 rounded-xl"
        >
          Retry
        </Button>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-3 py-16 text-zinc-500 dark:text-zinc-400">
        <Spinner className="size-4 text-purple-500" />
        <span className="font-sans text-xs">Fetching repositories from GitHub…</span>
      </div>
    );
  }

  if (unactivatedCount === 0) {
    if ((activeCount ?? 0) === 0) {
      return (
        <div className="py-16 text-center" data-testid="no-repos-found-notice">
          <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400">
            <AlertCircle className="size-6" />
          </div>
          <p className="font-sans text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            No repositories found
          </p>
          <p className="mt-1 font-sans text-xs text-zinc-500 dark:text-zinc-400 max-w-sm mx-auto leading-relaxed">
            Ensure your GitHub App installation has been granted access to repositories in your
            GitHub settings.
          </p>
          {connectGitHubUrl && (
            <div className="mt-4 flex justify-center">
              <a
                href={connectGitHubUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-500 dark:text-blue-400"
              >
                <span>Configure in GitHub</span>
                <ArrowUpRight className="size-3" />
              </a>
            </div>
          )}
        </div>
      );
    }

    return (
      <div className="py-16 text-center" data-testid="all-activated-notice">
        <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shadow-[0_0_20px_rgba(16,185,129,0.15)]">
          <CheckCircle2 className="size-6" />
        </div>
        <p className="font-sans text-sm font-semibold text-zinc-900 dark:text-zinc-100">
          All repositories activated
        </p>
        <p className="mt-1 font-sans text-xs text-zinc-500 dark:text-zinc-400 max-w-sm mx-auto leading-relaxed">
          Every accessible repository from your GitHub App installation is already active and
          monitored.
        </p>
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
          No available repositories match &ldquo;{searchQuery}&rdquo;
        </p>
        <p className="mt-1 font-sans text-xs text-zinc-500 dark:text-zinc-400">
          Check spelling or ensure the repository has been granted in your GitHub App settings.
        </p>
      </div>
    );
  }

  return (
    <div className="divide-y divide-zinc-200/60 dark:divide-white/6">
      {/* Table Header */}
      <div className="grid grid-cols-[1fr_auto_auto] sm:grid-cols-[1fr_150px_120px] items-center gap-3 px-5 py-2.5 bg-zinc-50/60 dark:bg-white/2 text-[11px] font-mono font-medium uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
        <span>Repository</span>
        <span className="hidden sm:block">Branch</span>
        <span className="text-right">Action</span>
      </div>

      {/* Rows */}
      {repos.map((repo) => {
        const isActivating = activatingRepoId === repo.github_repo_id;
        return (
          <div
            key={String(repo.github_repo_id)}
            className="grid grid-cols-[1fr_auto_auto] sm:grid-cols-[1fr_150px_120px] items-center gap-3 px-5 py-3 hover:bg-zinc-50/80 dark:hover:bg-white/3 transition-colors group"
            data-testid={`available-repo-row-${repo.github_repo_id}`}
          >
            {/* Repo Identity */}
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 bg-white shadow-2xs group-hover:border-zinc-300 dark:border-white/8 dark:bg-[#161926] dark:group-hover:border-white/15 transition-colors">
                <GitFork className="size-4 text-zinc-700 dark:text-zinc-300" />
              </div>
              <span className="font-sans text-xs sm:text-sm font-medium text-zinc-900 dark:text-zinc-100 truncate">
                {repo.full_name}
              </span>
            </div>

            {/* Default Branch */}
            <div className="hidden sm:flex items-center gap-1 min-w-0">
              <span className="inline-flex items-center gap-1 rounded-md border border-zinc-200/70 bg-zinc-100/70 px-2 py-0.5 font-mono text-[11px] text-zinc-600 dark:border-white/8 dark:bg-white/4 dark:text-zinc-400 max-w-full">
                <GitBranch className="size-3 shrink-0 text-zinc-400" />
                <span className="truncate">{repo.default_branch}</span>
              </span>
            </div>

            {/* Action */}
            <div className="flex justify-end">
              <Button
                size="xs"
                variant="default"
                disabled={isActivating || !canManage}
                loading={isActivating}
                onClick={() => onActivate(repo)}
                data-testid={`activate-btn-${repo.github_repo_id}`}
                className="gap-1.5 font-medium rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white shadow-2xs"
              >
                <Plus className="size-3" />
                <span>Activate</span>
              </Button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
