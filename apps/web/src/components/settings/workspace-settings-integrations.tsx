import Link from "next/link";
import type { OrgRole } from "@/db";
import { GitHubIntegrationCard } from "@/components/orgs/github-integration-card";
import { InstallGitHubAppButton } from "@/components/orgs/install-github-app-button";
import {
  SlackIntegrationCard,
  type SlackInstallationInfo,
} from "@/components/orgs/slack-integration-card";
import { Button } from "@/components/ui/button";

/** Groups GitHub and Slack connection status with the applicable controls. */
export function WorkspaceSettingsIntegrations({
  org,
  currentUserRole,
  slackInstallation,
  githubAppSlug,
}: {
  org: { id: string; slug: string; githubInstallationId: string | null };
  currentUserRole: OrgRole;
  slackInstallation: SlackInstallationInfo | null;
  githubAppSlug?: string;
}) {
  return (
    <section
      className="min-w-0 space-y-4 border-t border-hairline pt-6"
      aria-labelledby="settings-integrations-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="settings-integrations-heading" className="text-section font-medium tracking-tight">
          Integrations
        </h2>
        <Button
          variant="outline"
          size="sm"
          render={<Link href={`/dashboard/${org.slug}/settings/github`} />}
        >
          Manage Integration
        </Button>
      </div>
      {/* GitHub Integration Card */}
      <GitHubIntegrationCard
        orgId={org.id}
        orgSlug={org.slug}
        githubInstallationId={org.githubInstallationId}
        currentUserRole={currentUserRole}
        githubAppSlug={githubAppSlug}
        installAction={<InstallGitHubAppButton orgId={org.id} />}
      />
      {/* Slack Integration Card (Task 175) */}
      <SlackIntegrationCard
        orgId={org.id}
        currentUserRole={currentUserRole}
        installation={slackInstallation}
      />
    </section>
  );
}
