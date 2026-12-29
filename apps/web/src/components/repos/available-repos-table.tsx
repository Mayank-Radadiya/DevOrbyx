import { AlertCircle, ArrowUpRight, GitBranch, GitFork, Plus } from "lucide-react";
import type { AvailableRepo } from "@/lib/validations/repo";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { RepoConnectLoading } from "./repo-connect-loading";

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
      <div className="p-4 sm:p-6">
        <Alert variant="warning" role="note">
          <AlertCircle aria-hidden="true" className="size-4" />
          <AlertDescription>
            You have viewer/contributor access. Only organization Maintainers and Owners can
            activate new repositories.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (availableError) {
    return (
      <div className="p-4 sm:p-6">
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" className="size-4" />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <AlertDescription className="min-w-0 flex-1 basis-40 wrap-anywhere">
              {availableError}
            </AlertDescription>
            <Button variant="outline" size="sm" onClick={onRetry}>
              Retry
            </Button>
          </div>
        </Alert>
      </div>
    );
  }

  if (isLoading) {
    return <RepoConnectLoading message="Fetching repositories from GitHub…" />;
  }

  if (unactivatedCount === 0) {
    if ((activeCount ?? 0) === 0) {
      return (
        <EmptyState
          data-testid="no-repos-found-notice"
          title="No repositories found"
          description="Ensure your GitHub App installation has been granted access to repositories in your GitHub settings."
          action={
            connectGitHubUrl && (
              <a
                href={connectGitHubUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={buttonVariants({ variant: "outline" })}
              >
                <span>Configure in GitHub</span>
                <ArrowUpRight aria-hidden="true" />
              </a>
            )
          }
        />
      );
    }

    return (
      <EmptyState
        data-testid="all-activated-notice"
        title="All repositories activated"
        description="Every accessible repository from your GitHub App installation is already active and monitored."
      />
    );
  }

  if (repos.length === 0 && searchQuery) {
    return (
      <EmptyState
        data-testid="no-search-results-notice"
        title={<>No available repositories match &ldquo;{searchQuery}&rdquo;</>}
        description="Check spelling or ensure the repository has been granted in your GitHub App settings."
      />
    );
  }

  return (
    <table aria-label="Available repositories" className="w-full table-fixed text-left text-sm">
      <thead className="border-b border-hairline bg-surface text-caption text-muted-foreground">
        <tr>
          <th scope="col" className="py-2 ps-4 pe-2 font-medium sm:ps-6">
            Repository
          </th>
          <th scope="col" className="hidden w-36 px-2 py-2 font-medium @xl:table-cell">
            Branch
          </th>
          <th scope="col" className="w-32 py-2 ps-2 pe-4 text-right font-medium sm:pe-6">
            Action
          </th>
        </tr>
      </thead>
      <tbody className="divide-y divide-hairline">
        {repos.map((repo) => {
          const isActivating = activatingRepoId === repo.github_repo_id;
          return (
            <tr
              key={String(repo.github_repo_id)}
              className="hover:bg-surface-hover"
              data-testid={`available-repo-row-${repo.github_repo_id}`}
            >
              <td className="py-3 ps-4 pe-2 sm:ps-6">
                <span className="flex items-center gap-2 font-medium">
                  <GitFork
                    aria-hidden="true"
                    className="hidden size-4 shrink-0 text-muted-foreground @sm:block"
                  />
                  <span className="min-w-0 wrap-anywhere">{repo.full_name}</span>
                </span>
              </td>
              <td className="hidden px-2 py-3 @xl:table-cell">
                <span className="flex items-center gap-2 font-mono text-xs text-muted-foreground">
                  <GitBranch aria-hidden="true" className="size-3 shrink-0" />
                  <span className="min-w-0 wrap-anywhere">{repo.default_branch}</span>
                </span>
              </td>
              <td className="py-2 ps-2 pe-4 text-right sm:pe-6">
                <Button
                  size="sm"
                  className="min-h-(--target)"
                  disabled={isActivating || !canManage}
                  loading={isActivating}
                  onClick={() => onActivate(repo)}
                  data-testid={`activate-btn-${repo.github_repo_id}`}
                >
                  <Plus aria-hidden="true" />
                  <span>Activate</span>
                </Button>
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
