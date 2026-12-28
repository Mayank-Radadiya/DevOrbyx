import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import {
  GitFork,
  Shield,
  ScrollText,
  Webhook,
  Key,
  Radio,
  ShieldCheck,
  Database,
  Download,
} from "lucide-react";
import { db, orgs, orgMemberships, users, slackInstallations, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import type { MemberWithUser } from "@/lib/validations/org";
import { Card, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MembersTable } from "@/components/orgs/members-table";
import { GitHubIntegrationCard } from "@/components/orgs/github-integration-card";
import { SlackIntegrationCard } from "@/components/orgs/slack-integration-card";
import { InstallGitHubAppButton } from "@/components/orgs/install-github-app-button";
import { DangerZone } from "@/components/settings/danger-zone";

const settingsLinks = [
  {
    icon: Shield,
    title: "Custom AI Guardrails",
    description:
      "Configure explicit compliance rules, coding standards, and review guidelines enforced by the AI model during PR reviews and issue triage.",
    path: "guardrails",
    action: "Manage Guardrails",
  },
  {
    icon: ScrollText,
    title: "Audit Logs",
    description:
      "Review the immutable activity trail of member, billing, guardrail, and repository actions across the organization.",
    path: "audit-logs",
    action: "View Audit Logs",
  },
  {
    icon: Download,
    title: "Audit Export",
    description:
      "Preview the first 20 ledger entries for a date range and download the full export as CSV or JSON.",
    path: "audit",
    action: "Export Audit Logs",
  },
  {
    icon: ShieldCheck,
    title: "Network Security",
    description:
      "Restrict dashboard and API access to trusted corporate networks with IP allowlisting. Enterprise plan feature.",
    path: "security",
    action: "Manage IP Rules",
  },
  {
    icon: Shield,
    title: "Custom Policy Engine",
    description:
      "Define deterministic regex policy rules and standards to ban deprecated APIs and enforce internal security policies.",
    path: "security/rules",
    action: "Manage Rules",
  },
  {
    icon: Webhook,
    title: "Outbound Webhooks",
    description:
      "Register signed outbound endpoints and inspect delivery history for external integrations.",
    path: "webhooks",
    action: "Manage Webhooks",
  },
  {
    icon: Key,
    title: "Directory Sync (SCIM 2.0)",
    description:
      "Connect Okta, Azure AD, or Google Workspace to automate employee provisioning and instant de-provisioning.",
    path: "scim",
    action: "Configure SCIM",
  },
  {
    icon: Radio,
    title: "Audit Log Streaming (SIEM)",
    description:
      "Forward security audit events in real-time to external SIEM platforms like Datadog, Splunk, or custom HTTPS webhooks.",
    path: "audit-streaming",
    action: "Manage Streaming",
  },
  {
    icon: Database,
    title: "Data & Retention",
    description:
      "View your organization's data footprint and manage retention. Owner-only purge control included.",
    path: "data",
    action: "Manage Data",
  },
];

export const dynamic = "force-dynamic";

interface OrgSettingsPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: OrgSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Settings & Members | ${slug} | DevOrbyx`,
    description: `Manage team members, roles, and settings for ${slug} on DevOrbyx.`,
  };
}

/** Shows workspace settings, team access and integration controls. */
export default async function OrgSettingsPage({ params }: OrgSettingsPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings`);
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

  // 2. Check current user's membership and active role
  const [userMembership] = await db
    .select({
      role: orgMemberships.role,
    })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!userMembership) {
    redirect("/dashboard");
  }

  const currentUserRole = userMembership.role as OrgRole;

  // Spec (Task 40): settings page restricted to Owner/Maintainer; lower roles bounced.
  if (!hasRequiredRole(currentUserRole, "maintainer")) {
    redirect(`/dashboard/${slug}`);
  }

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-8 px-4 py-6 sm:px-6 sm:py-8">
      <header className="space-y-2 border-b border-border pb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-[2rem]">
          Organization settings
        </h1>
        <p className="max-w-prose wrap-anywhere text-sm text-muted-foreground">
          Manage workspace access, integrations, and policies for {org.name}.
        </p>
      </header>
      <Suspense fallback={<SettingsDetailsLoading />}>
        <SettingsDetails
          org={org}
          currentUserRole={currentUserRole}
          currentUserId={session.user.id}
        />
      </Suspense>

      <nav
        aria-labelledby="settings-tools-heading"
        className="space-y-4 border-t border-border pt-6"
      >
        <h2 id="settings-tools-heading" className="text-xl font-semibold">
          Workspace tools
        </h2>
        <ul className="divide-y divide-border rounded-[var(--radius-panel)] border border-border">
          {settingsLinks.map(({ icon: Icon, title, description, path, action }) => (
            <li
              key={path}
              className="flex flex-col items-start gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 gap-3">
                <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold">{title}</h3>
                  <p className="max-w-prose text-sm text-muted-foreground">{description}</p>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                render={<Link href={`/dashboard/${org.slug}/settings/${path}`} />}
              >
                {action}
                <span aria-hidden="true">&rarr;</span>
              </Button>
            </li>
          ))}
        </ul>
      </nav>
      {/* Danger Zone (Task 182: GDPR/CCPA Automated Deletion) */}
      <DangerZone orgId={org.id} orgSlug={org.slug} currentUserRole={currentUserRole} />
    </div>
  );
}

function SettingsDetailsLoading() {
  return (
    <div className="space-y-8" role="status">
      <span className="sr-only">Loading members and integrations</span>
      <div className="space-y-4" aria-hidden="true">
        <Skeleton className="h-6 w-48 motion-reduce:animate-none" />
        <Skeleton className="h-9 w-full max-w-sm motion-reduce:animate-none" />
        <Skeleton className="h-36 w-full motion-reduce:animate-none" />
      </div>
      <div className="space-y-4 border-t border-border pt-6" aria-hidden="true">
        <Skeleton className="h-6 w-32 motion-reduce:animate-none" />
        <Skeleton className="h-32 w-full motion-reduce:animate-none" />
      </div>
    </div>
  );
}

async function SettingsDetails({
  org,
  currentUserRole,
  currentUserId,
}: {
  org: Pick<typeof orgs.$inferSelect, "id" | "slug" | "githubInstallationId">;
  currentUserRole: OrgRole;
  currentUserId: string;
}) {
  // 3. Fetch all organization members with user profile details
  const rawMembers = await db
    .select({
      id: orgMemberships.id,
      orgId: orgMemberships.orgId,
      userId: orgMemberships.userId,
      role: orgMemberships.role,
      createdAt: orgMemberships.createdAt,
      updatedAt: orgMemberships.updatedAt,
      user: {
        id: users.id,
        githubUsername: users.githubUsername,
        email: users.email,
        avatarUrl: users.avatarUrl,
      },
    })
    .from(orgMemberships)
    .innerJoin(users, eq(orgMemberships.userId, users.id))
    .where(eq(orgMemberships.orgId, org.id));

  // 3b. Slack workspace link (Task 175) — drives the connector card below.
  const [slackInstallation] = await db
    .select({
      teamName: slackInstallations.teamName,
      defaultChannelId: slackInstallations.defaultChannelId,
      defaultChannelName: slackInstallations.defaultChannelName,
    })
    .from(slackInstallations)
    .where(eq(slackInstallations.orgId, org.id))
    .limit(1);

  const members: MemberWithUser[] = rawMembers.map((m) => ({
    id: m.id,
    orgId: m.orgId,
    userId: m.userId,
    role: m.role as OrgRole,
    createdAt: m.createdAt,
    updatedAt: m.updatedAt ?? undefined,
    user: {
      id: m.user.id,
      githubUsername: m.user.githubUsername,
      email: m.user.email,
      avatarUrl: m.user.avatarUrl,
    },
  }));

  return (
    <>
      <section className="min-w-0 space-y-4" aria-labelledby="settings-members-heading">
        <h2 id="settings-members-heading" className="text-xl font-semibold">
          Team members and permissions
        </h2>
        <MembersTable
          orgId={org.id}
          orgSlug={org.slug}
          currentUserId={currentUserId}
          currentUserRole={currentUserRole}
          initialMembers={members}
        />
      </section>
      <section
        className="space-y-4 border-t border-border pt-6"
        aria-labelledby="settings-integrations-heading"
      >
        <h2 id="settings-integrations-heading" className="text-xl font-semibold">
          Integrations
        </h2>
        {/* GitHub Integration Card */}
        <GitHubIntegrationCard
          orgId={org.id}
          orgSlug={org.slug}
          githubInstallationId={org.githubInstallationId}
          currentUserRole={currentUserRole}
          githubAppSlug={process.env.NEXT_PUBLIC_GITHUB_APP_SLUG}
        />
        {/* Slack Integration Card (Task 175) */}
        <SlackIntegrationCard
          orgId={org.id}
          currentUserRole={currentUserRole}
          installation={slackInstallation ?? null}
        />
        {/* Automated GitHub App Onboarding Card (Task 169) */}
        <Card className="border-border" data-testid="github-app-onboarding-card">
          <CardHeader className="pb-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="flex size-8 items-center justify-center shrink-0 rounded-[var(--radius-control)] bg-surface text-muted-foreground">
                    <GitFork className="size-4" />
                  </span>
                  <CardTitle className="text-lg font-semibold">GitHub App Onboarding</CardTitle>
                </div>
                <CardDescription>
                  Self-serve automated installation flow to ingest, sync, and configure authorized
                  repositories.
                </CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {currentUserRole === "owner" && !org.githubInstallationId && (
                  <InstallGitHubAppButton orgId={org.id} />
                )}
                <Button
                  variant="outline"
                  size="sm"
                  render={<Link href={`/dashboard/${org.slug}/settings/github`} />}
                >
                  <span>Manage Integration</span>
                  <span aria-hidden="true">&rarr;</span>
                </Button>
              </div>
            </div>
          </CardHeader>
        </Card>
      </section>
    </>
  );
}
