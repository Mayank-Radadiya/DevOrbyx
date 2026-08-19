import Link from "next/link";
import { ExternalLink, CheckCircle2, AlertTriangle, GitFork } from "lucide-react";
import type { OrgRole } from "@/db";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className || "size-4"}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
      />
    </svg>
  );
}

export interface GitHubIntegrationCardProps {
  orgId: string;
  orgSlug: string;
  githubInstallationId: string | null | undefined;
  currentUserRole: OrgRole;
  githubAppSlug?: string;
}

/**
 * GitHub Integration Settings Card.
 *
 * Provides the entry point for installing the DevOrbit GitHub App with org-scoped state linking.
 * - Connected State: Displays active confirmation badge, installation ID, and repository management link.
 * - Unconnected State (Owner/Maintainer): Displays "Connect GitHub" button linking to GitHub App install flow with ?state=<orgId>.
 * - Unconnected State (Contributor/Viewer): Displays read-only message restricting installation actions.
 */
export function GitHubIntegrationCard({
  orgId,
  orgSlug,
  githubInstallationId,
  currentUserRole,
  githubAppSlug = process.env.NEXT_PUBLIC_GITHUB_APP_SLUG,
}: GitHubIntegrationCardProps) {
  const isConnected = Boolean(githubInstallationId && githubInstallationId.trim().length > 0);
  const canManage = currentUserRole === "owner" || currentUserRole === "maintainer";

  return (
    <Card className="border-border/80 shadow-sm" data-slot="github-integration-card">
      <CardHeader className="pb-4">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <GitHubIcon className="size-5 text-foreground" />
            <CardTitle className="text-lg font-semibold">GitHub Integration</CardTitle>
          </div>
          {isConnected ? (
            <Badge
              variant="outline"
              className="bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 font-medium flex items-center gap-1"
            >
              <CheckCircle2 className="size-3" />
              Connected
            </Badge>
          ) : (
            <Badge variant="secondary" className="font-normal text-muted-foreground">
              Not Connected
            </Badge>
          )}
        </div>
        <CardDescription>
          Connect your organization with the DevOrbit GitHub App to enable automated AI code
          reviews, triage, and pull request workflows.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isConnected ? (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-border/60 bg-muted/20 p-4">
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">GitHub App is active and linked</p>
              <p className="text-xs text-muted-foreground font-mono">
                {`Installation ID: ${githubInstallationId}`}
              </p>
            </div>
            <Link
              href={`/dashboard/${orgSlug}/repos/connect`}
              className={buttonVariants({ variant: "default" })}
            >
              <GitFork className="size-4 mr-1.5" />
              Manage Repositories
            </Link>
          </div>
        ) : canManage ? (
          <div className="flex flex-col gap-4 rounded-lg border border-border/60 bg-muted/20 p-4">
            {!githubAppSlug ? (
              <div className="space-y-3">
                <p className="text-sm text-destructive flex items-center gap-1.5 font-medium">
                  <AlertTriangle className="size-4 shrink-0" />
                  GitHub App Slug is missing in environment configuration
                  (NEXT_PUBLIC_GITHUB_APP_SLUG)
                </p>
                <Button disabled variant="outline">
                  <GitHubIcon className="size-4 mr-2" />
                  Connect GitHub
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <p className="text-sm font-medium text-foreground">
                    Connect your GitHub account or organization
                  </p>
                  <p className="text-xs text-muted-foreground">
                    You will be redirected to GitHub to select repositories for this organization.
                  </p>
                </div>
                <a
                  href={`https://github.com/apps/${githubAppSlug}/installations/new?state=${orgId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={buttonVariants({ variant: "default" })}
                >
                  <GitHubIcon className="size-4 mr-2" />
                  Connect GitHub
                  <ExternalLink className="size-3.5 ml-1.5 opacity-70" />
                </a>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-lg border border-border/60 bg-muted/30 p-4 text-sm text-muted-foreground">
            GitHub is not connected. Contact an org owner.
          </div>
        )}
      </CardContent>
    </Card>
  );
}
