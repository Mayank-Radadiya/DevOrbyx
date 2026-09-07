import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import {
  Building2,
  Settings,
  CheckCircle2,
  AlertTriangle,
  GitBranch,
  GitFork,
  ExternalLink,
} from "lucide-react";
import { db, orgs, orgMemberships, repos, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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

export async function generateMetadata({ params }: GitHubSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `GitHub App Integration | ${slug} | DevOrbit`,
    description: `Manage the DevOrbit GitHub App integration and repository synchronization for ${slug}.`,
  };
}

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
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Breadcrumb Navigation */}
        <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
          <div className="flex flex-wrap items-center gap-2.5 text-muted-foreground text-sm">
            <Link
              href={`/dashboard/${org.slug}`}
              className="flex items-center gap-1.5 hover:text-foreground transition-colors"
            >
              <Building2 className="size-4" />
              <span>{org.name}</span>
            </Link>
            <span>/</span>
            <Link
              href={`/dashboard/${org.slug}/settings`}
              className="flex items-center gap-1.5 hover:text-foreground transition-colors"
            >
              <Settings className="size-4" />
              <span>Settings</span>
            </Link>
            <span>/</span>
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              GitHub Integration
            </span>
          </div>

          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                <span>GitHub App Integration</span>
                <Badge variant="secondary" className="font-mono text-xs font-normal">
                  {org.slug}
                </Badge>
              </h1>
              <p className="text-muted-foreground text-sm">
                Install and configure the DevOrbit GitHub App to enable automated repository sync,
                AI PR reviews, and code intelligence.
              </p>
            </div>
          </div>
        </div>

        {/* Sync Success / Error Alert Notification */}
        {sync === "success" && (
          <div
            data-testid="sync-success-banner"
            className="flex items-center gap-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-4 text-emerald-700 dark:text-emerald-400"
          >
            <CheckCircle2 className="size-5 shrink-0" />
            <div className="text-sm">
              <p className="font-semibold">GitHub App successfully installed and synced!</p>
              <p className="text-xs opacity-90">
                Authorized repositories have been ingested into your DevOrbit workspace.
              </p>
            </div>
          </div>
        )}

        {sync === "error" && (
          <div
            data-testid="sync-error-banner"
            className="flex items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-destructive"
          >
            <AlertTriangle className="size-5 shrink-0" />
            <div className="text-sm">
              <p className="font-semibold">Repository synchronization notice</p>
              <p className="text-xs opacity-90">
                GitHub App was linked, but some repositories could not be immediately fetched. You
                can retry syncing or check repository permissions.
              </p>
            </div>
          </div>
        )}

        {/* Installation Status Card */}
        <Card className="border-border/80 shadow-sm">
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CardTitle className="text-lg font-semibold">Connection Status</CardTitle>
              </div>
              {isConnected ? (
                <Badge
                  variant="outline"
                  className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 font-medium flex items-center gap-1"
                >
                  <CheckCircle2 className="size-3" />
                  Active & Connected
                </Badge>
              ) : (
                <Badge variant="secondary" className="font-normal text-muted-foreground">
                  Not Installed
                </Badge>
              )}
            </div>
            <CardDescription>
              The DevOrbit GitHub App requires read/write access to code, pull requests, and issues.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {isConnected ? (
              <div className="space-y-4">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-border/60 bg-muted/20 p-4">
                  <div className="space-y-1">
                    <p className="text-sm font-medium text-foreground">GitHub App Installed</p>
                    <p className="text-xs text-muted-foreground font-mono">
                      {`Installation ID: ${org.githubInstallationId}`}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {isOwner && (
                      <InstallGitHubAppButton
                        orgId={org.id}
                        variant="outline"
                        className="text-xs"
                      />
                    )}
                    <Link
                      href={`/dashboard/${org.slug}/repos/connect`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition-all hover:bg-primary/90 shadow-xs"
                    >
                      <GitFork className="size-3.5" />
                      <span>Configure Repos</span>
                    </Link>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-4 rounded-lg border border-border/60 bg-muted/20 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <p className="text-sm font-medium text-foreground">
                    Connect your GitHub Organization
                  </p>
                  <p className="text-xs text-muted-foreground">
                    You will be redirected to GitHub to install the DevOrbit app and select
                    authorized repositories.
                  </p>
                </div>
                {isOwner ? (
                  <InstallGitHubAppButton orgId={org.id} />
                ) : (
                  <p className="text-xs text-muted-foreground italic">
                    Owner permissions required to install the GitHub App.
                  </p>
                )}
              </div>
            )}
          </CardContent>
        </Card>

        {/* Synced Repositories Card */}
        <Card className="border-border/80 shadow-sm">
          <CardHeader className="pb-4">
            <div className="flex items-center justify-between">
              <div>
                <CardTitle className="text-lg font-semibold flex items-center gap-2">
                  <GitBranch className="size-4 text-primary" />
                  <span>Synced Repositories</span>
                </CardTitle>
                <CardDescription>
                  {orgRepos.length > 0
                    ? `${orgRepos.length} repository${orgRepos.length === 1 ? "" : "ies"} synchronized from GitHub.`
                    : "No repositories synchronized yet. Complete the GitHub App installation to sync repositories."}
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            {orgRepos.length > 0 ? (
              <div className="divide-y divide-border/60 rounded-lg border border-border/60 overflow-hidden">
                {orgRepos.map((repo) => (
                  <div
                    key={repo.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 p-3.5 hover:bg-muted/10 transition-colors"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <Link
                          href={`/dashboard/${org.slug}/repos/${repo.id}`}
                          className="font-medium text-sm text-foreground hover:underline flex items-center gap-1.5"
                        >
                          <span>{repo.fullName}</span>
                          <ExternalLink className="size-3 text-muted-foreground" />
                        </Link>
                        <Badge variant="outline" className="text-xs font-mono">
                          {repo.defaultBranch}
                        </Badge>
                      </div>
                      <p className="text-xs text-muted-foreground font-mono">
                        GitHub ID: {repo.githubRepoId}
                      </p>
                    </div>
                    <div>
                      <Badge
                        variant="outline"
                        className={
                          repo.ingestionStatus === "ready"
                            ? "bg-emerald-500/10 text-emerald-600 border-emerald-500/30 text-xs"
                            : "bg-amber-500/10 text-amber-600 border-amber-500/30 text-xs"
                        }
                      >
                        {repo.ingestionStatus}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-8 text-center text-sm text-muted-foreground">
                No repositories have been synchronized yet.
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
