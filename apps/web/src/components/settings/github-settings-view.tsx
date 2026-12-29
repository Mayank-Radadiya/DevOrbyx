import Link from "next/link";
import { AlertTriangle, CheckCircle2, GitFork } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { InstallGitHubAppButton } from "@/components/orgs/install-github-app-button";

interface GitHubSettingsViewProps {
  org: { id: string; slug: string; githubInstallationId: string | null };
  orgRepos: {
    id: string;
    githubRepoId: string;
    fullName: string;
    defaultBranch: string | null;
    ingestionStatus: string;
  }[];
  isOwner: boolean;
  sync?: string;
}

/** Shows installation authority, synchronization feedback and the resulting repository list. */
export function GitHubSettingsView({ org, orgRepos, isOwner, sync }: GitHubSettingsViewProps) {
  const isConnected = Boolean(org.githubInstallationId?.trim());
  return (
    <>
      {sync === "success" && (
        <Alert role="status" variant="success" data-testid="sync-success-banner">
          <CheckCircle2 aria-hidden="true" className="size-4" />
          <p className="font-semibold">GitHub App successfully installed and synced!</p>
          <AlertDescription>
            Authorized repositories have been ingested into your DevOrbyx workspace.
          </AlertDescription>
        </Alert>
      )}

      {sync === "error" && (
        <Alert variant="destructive" data-testid="sync-error-banner">
          <AlertTriangle aria-hidden="true" className="size-4" />
          <p className="font-semibold">Repository synchronization notice</p>
          <AlertDescription>
            GitHub App was linked, but some repositories could not be immediately fetched. You can
            retry syncing or check repository permissions.
          </AlertDescription>
        </Alert>
      )}

      <section aria-labelledby="github-connection" className="min-w-0 space-y-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 id="github-connection" className="text-section font-medium tracking-tight">
            Connection status
          </h2>
          {isConnected ? (
            <Badge variant="success">
              <CheckCircle2 aria-hidden="true" className="size-3" />
              Active &amp; Connected
            </Badge>
          ) : (
            <Badge variant="secondary">Not Installed</Badge>
          )}
        </div>
        <p className="max-w-prose text-sm text-muted-foreground">
          The DevOrbyx GitHub App requires read/write access to code, pull requests, and issues.
        </p>
        <div className="flex min-w-0 flex-col items-start gap-4 rounded-(--radius-panel) border border-hairline bg-panel p-4 sm:flex-row sm:items-center sm:justify-between">
          {isConnected ? (
            <>
              <p className="min-w-0 wrap-anywhere font-mono text-sm tabular-nums text-muted-foreground">
                {`Installation ID: ${org.githubInstallationId}`}
              </p>
              <Button render={<Link href={`/dashboard/${org.slug}/repos/connect`} />}>
                <GitFork aria-hidden="true" className="size-4" />
                Configure Repos
              </Button>
            </>
          ) : (
            <>
              <div className="min-w-0 space-y-1">
                <p className="font-medium">Connect your GitHub organization</p>
                <p className="max-w-prose text-sm text-muted-foreground">
                  Continue to GitHub to install the DevOrbyx App and select authorized repositories.
                </p>
              </div>
              {isOwner ? (
                <InstallGitHubAppButton orgId={org.id} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  Owner permissions required to install the GitHub App.
                </p>
              )}
            </>
          )}
        </div>
      </section>

      <section
        aria-labelledby="github-repositories"
        className="min-w-0 space-y-3 border-t border-hairline pt-6"
      >
        <h2 id="github-repositories" className="text-section font-medium tracking-tight">
          Synced repositories
        </h2>
        {orgRepos.length > 0 ? (
          <>
            <p className="text-sm tabular-nums text-muted-foreground">
              {`${orgRepos.length} ${orgRepos.length === 1 ? "repository" : "repositories"} synchronized from GitHub.`}
            </p>
            <ul className="divide-y divide-hairline rounded-(--radius-panel) border border-hairline">
              {orgRepos.map((repo) => (
                <li
                  key={repo.id}
                  className="flex min-w-0 flex-wrap items-start justify-between gap-2 px-4 py-3"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                      <Link
                        href={`/dashboard/${org.slug}/repos/${repo.id}`}
                        className="min-w-0 wrap-anywhere rounded-(--radius-control) text-sm font-medium text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                      >
                        {repo.fullName}
                      </Link>
                      <span className="min-w-0 wrap-anywhere font-mono text-xs text-muted-foreground">
                        {repo.defaultBranch}
                      </span>
                    </div>
                    <p className="wrap-anywhere font-mono text-xs tabular-nums text-muted-foreground">
                      GitHub ID: {repo.githubRepoId}
                    </p>
                  </div>
                  <Badge variant={repo.ingestionStatus === "ready" ? "success" : "warning"}>
                    {repo.ingestionStatus}
                  </Badge>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <EmptyState
            heading="h3"
            className="rounded-(--radius-panel) border border-dashed border-hairline"
            title="No repositories have been synchronized yet."
            description={
              isConnected
                ? "Use Configure Repos to select repositories to sync from GitHub."
                : "Connect the GitHub App to select repositories to sync."
            }
          />
        )}
      </section>
    </>
  );
}
