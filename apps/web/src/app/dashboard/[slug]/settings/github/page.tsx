import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { AlertTriangle, CheckCircle2, GitFork } from "lucide-react";
import { db, orgs, orgMemberships, repos, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { BillingSettingsFrame } from "@/components/settings/billing-settings-frame";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { InstallGitHubAppButton } from "@/components/orgs/install-github-app-button";

export const dynamic = "force-dynamic";

interface GitHubSettingsPageProps {
  params: Promise<{
    slug: string;
  }>;
  searchParams: Promise<{
    sync?: string;
  }>;
}

/** Names the workspace GitHub integration route. */
export async function generateMetadata({ params }: GitHubSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `GitHub App Integration | ${slug} | DevOrbyx`,
    description: `Manage the DevOrbyx GitHub App integration and repository synchronization for ${slug}.`,
  };
}

/** Shows installation status and the active repositories synced from GitHub. */
export default async function GitHubSettingsPage({
  params,
  searchParams,
}: GitHubSettingsPageProps) {
  const { slug } = await params;
  const { sync } = await searchParams;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/github`);
  }

  // 1. Fetch organization details
  const [org] = await db
    .select({
      id: orgs.id,
      name: orgs.name,
      slug: orgs.slug,
      githubInstallationId: orgs.githubInstallationId,
      createdAt: orgs.createdAt,
    })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  // 2. Check user's membership and active role
  const [membership] = await db
    .select({
      role: orgMemberships.role,
    })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!membership) {
    redirect("/dashboard");
  }

  const currentUserRole = membership.role as OrgRole;
  if (!hasRequiredRole(currentUserRole, "maintainer")) {
    redirect(`/dashboard/${slug}`);
  }

  // 3. Fetch synced repositories for this organization
  const orgRepos = await db
    .select({
      id: repos.id,
      githubRepoId: repos.githubRepoId,
      fullName: repos.fullName,
      defaultBranch: repos.defaultBranch,
      isActive: repos.isActive,
      ingestionStatus: repos.ingestionStatus,
      createdAt: repos.createdAt,
    })
    .from(repos)
    .where(and(eq(repos.orgId, org.id), eq(repos.isActive, true)));

  const isConnected = Boolean(
    org.githubInstallationId && org.githubInstallationId.trim().length > 0
  );
  const isOwner = currentUserRole === "owner";

  return (
    <BillingSettingsFrame
      title="GitHub App Integration"
      description="Connect the DevOrbyx GitHub App to sync repositories and enable AI pull request reviews."
      breadcrumb={{ org, current: "GitHub Integration" }}
    >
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
          <h2 id="github-connection" className="text-xl font-semibold">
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
        <div className="flex min-w-0 flex-col items-start gap-4 rounded-(--radius-panel) border border-border bg-surface p-4 md:flex-row md:items-center md:justify-between">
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
        className="min-w-0 space-y-3 border-t border-border pt-6"
      >
        <h2 id="github-repositories" className="text-xl font-semibold">
          Synced repositories
        </h2>
        {orgRepos.length > 0 ? (
          <>
            <p className="text-sm tabular-nums text-muted-foreground">
              {`${orgRepos.length} ${orgRepos.length === 1 ? "repository" : "repositories"} synchronized from GitHub.`}
            </p>
            <ul className="divide-y divide-border rounded-(--radius-panel) border border-border">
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
            className="rounded-(--radius-panel) border border-dashed border-border"
            title="No repositories have been synchronized yet."
            description={
              isConnected
                ? "Use Configure Repos to select repositories to sync from GitHub."
                : "Connect the GitHub App to select repositories to sync."
            }
          />
        )}
      </section>
    </BillingSettingsFrame>
  );
}
