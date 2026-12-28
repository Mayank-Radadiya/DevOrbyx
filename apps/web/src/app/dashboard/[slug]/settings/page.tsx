import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import {
  Users,
  Settings,
  Building2,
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
import { GitFork } from "lucide-react";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { MembersTable } from "@/components/orgs/members-table";
import { GitHubIntegrationCard } from "@/components/orgs/github-integration-card";
import { SlackIntegrationCard } from "@/components/orgs/slack-integration-card";
import { InstallGitHubAppButton } from "@/components/orgs/install-github-app-button";
import { DangerZone } from "@/components/settings/danger-zone";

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
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Page Header */}
        <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
          <div className="flex flex-wrap items-center gap-2.5 text-muted-foreground text-sm">
            <span className="flex items-center gap-1.5 hover:text-foreground transition-colors">
              <Building2 className="size-4" />
              <span>{org.name}</span>
            </span>
            <span>/</span>
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <Settings className="size-4" />
              <span>Settings</span>
            </span>
          </div>

          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                <span>Organization Settings</span>
                <Badge variant="secondary" className="font-mono text-xs font-normal">
                  {org.slug}
                </Badge>
              </h1>
              <p className="text-muted-foreground text-sm">
                Manage your team members, workspace access, and organization governance.
              </p>
            </div>
          </div>
        </div>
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
        {/* Automated GitHub App Onboarding Card (Task 169) */}{" "}
        <Card
          className="border-border/80 shadow-sm transition-all hover:border-primary/40"
          data-testid="github-app-onboarding-card"
        >
          <CardHeader className="pb-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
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
                <Link
                  href={`/dashboard/${org.slug}/settings/github`}
                  className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg bg-secondary px-3.5 py-2 text-xs font-semibold text-secondary-foreground transition-all hover:bg-secondary/90 shadow-xs"
                >
                  <span>Manage Integration</span>
                  <span aria-hidden="true">&rarr;</span>
                </Link>
              </div>
            </div>
          </CardHeader>
        </Card>
        {/* Custom AI Guardrails Navigation Card */}
        <Card className="border-border/80 shadow-sm transition-all hover:border-primary/40">
          <CardHeader className="pb-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Shield className="size-4" />
                  </span>
                  <CardTitle className="text-lg font-semibold">Custom AI Guardrails</CardTitle>
                </div>
                <CardDescription>
                  Configure explicit compliance rules, coding standards, and review guidelines
                  enforced by the AI model during PR reviews and issue triage.
                </CardDescription>
              </div>
              <Link
                href={`/dashboard/${org.slug}/settings/guardrails`}
                className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition-all hover:bg-primary/90 shadow-xs"
              >
                <span>Manage Guardrails</span>
                <span aria-hidden="true">&rarr;</span>
              </Link>
            </div>
          </CardHeader>
        </Card>
        {/* Audit Logs Navigation Card */}
        <Card className="border-border/80 shadow-sm transition-all hover:border-primary/40">
          <CardHeader className="pb-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <ScrollText className="size-4" />
                  </span>
                  <CardTitle className="text-lg font-semibold">Audit Logs</CardTitle>
                </div>
                <CardDescription>
                  Review the immutable activity trail of member, billing, guardrail, and repository
                  actions across the organization.
                </CardDescription>
              </div>
              <Link
                href={`/dashboard/${org.slug}/settings/audit-logs`}
                className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition-all hover:bg-primary/90 shadow-xs"
              >
                <span>View Audit Logs</span>
                <span aria-hidden="true">&rarr;</span>
              </Link>
            </div>
          </CardHeader>
        </Card>
        {/* Audit Export Navigation Card (Owner-only download UI) */}
        <Card className="border-border/80 shadow-sm transition-all hover:border-primary/40">
          <CardHeader className="pb-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Download className="size-4" />
                  </span>
                  <CardTitle className="text-lg font-semibold">Audit Export</CardTitle>
                </div>
                <CardDescription>
                  Preview the first 20 ledger entries for a date range and download the full export
                  as CSV or JSON.
                </CardDescription>
              </div>
              <Link
                href={`/dashboard/${org.slug}/settings/audit`}
                className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition-all hover:bg-primary/90 shadow-xs"
              >
                <span>Export Audit Logs</span>
                <span aria-hidden="true">&rarr;</span>
              </Link>
            </div>
          </CardHeader>
        </Card>
        {/* Network Security Navigation Card (Task 119) */}
        <Card className="border-border/80 shadow-sm transition-all hover:border-primary/40">
          <CardHeader className="pb-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <ShieldCheck className="size-4" />
                  </span>
                  <CardTitle className="text-lg font-semibold">Network Security</CardTitle>
                </div>
                <CardDescription>
                  Restrict dashboard and API access to trusted corporate networks with IP
                  allowlisting. Enterprise plan feature.
                </CardDescription>
              </div>
              <Link
                href={`/dashboard/${org.slug}/settings/security`}
                className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition-all hover:bg-primary/90 shadow-xs"
              >
                <span>Manage IP Rules</span>
                <span aria-hidden="true">&rarr;</span>
              </Link>
            </div>
          </CardHeader>
        </Card>
        {/* Custom Policy Rules Navigation Card (Task 132) */}
        <Card className="border-border/80 shadow-sm transition-all hover:border-primary/40">
          <CardHeader className="pb-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Shield className="size-4" />
                  </span>
                  <CardTitle className="text-lg font-semibold">Custom Policy Engine</CardTitle>
                </div>
                <CardDescription>
                  Define deterministic regex policy rules and standards to ban deprecated APIs and
                  enforce internal security policies.
                </CardDescription>
              </div>
              <Link
                href={`/dashboard/${org.slug}/settings/security/rules`}
                className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition-all hover:bg-primary/90 shadow-xs"
              >
                <span>Manage Rules</span>
                <span aria-hidden="true">&rarr;</span>
              </Link>
            </div>
          </CardHeader>
        </Card>
        {/* Outbound Webhooks Navigation Card */}
        <Card className="border-border/80 shadow-sm transition-all hover:border-primary/40">
          <CardHeader className="pb-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Webhook className="size-4" />
                  </span>
                  <CardTitle className="text-lg font-semibold">Outbound Webhooks</CardTitle>
                </div>
                <CardDescription>
                  Register signed outbound endpoints and inspect delivery history for external
                  integrations.
                </CardDescription>
              </div>
              <Link
                href={`/dashboard/${org.slug}/settings/webhooks`}
                className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition-all hover:bg-primary/90 shadow-xs"
              >
                <span>Manage Webhooks</span>
                <span aria-hidden="true">&rarr;</span>
              </Link>
            </div>
          </CardHeader>
        </Card>
        {/* SCIM 2.0 Directory Sync Navigation Card */}
        <Card className="border-border/80 shadow-sm transition-all hover:border-primary/40">
          <CardHeader className="pb-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Key className="size-4" />
                  </span>
                  <CardTitle className="text-lg font-semibold">Directory Sync (SCIM 2.0)</CardTitle>
                </div>
                <CardDescription>
                  Connect Okta, Azure AD, or Google Workspace to automate employee provisioning and
                  instant de-provisioning.
                </CardDescription>
              </div>
              <Link
                href={`/dashboard/${org.slug}/settings/scim`}
                className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition-all hover:bg-primary/90 shadow-xs"
              >
                <span>Configure SCIM</span>
                <span aria-hidden="true">&rarr;</span>
              </Link>
            </div>
          </CardHeader>
        </Card>
        {/* Audit Log Streaming (SIEM Integration) Navigation Card */}
        <Card className="border-border/80 shadow-sm transition-all hover:border-primary/40">
          <CardHeader className="pb-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-emerald-500/10 text-emerald-600">
                    <Radio className="size-4" />
                  </span>
                  <CardTitle className="text-lg font-semibold">
                    Audit Log Streaming (SIEM)
                  </CardTitle>
                </div>
                <CardDescription>
                  Forward security audit events in real-time to external SIEM platforms like
                  Datadog, Splunk, or custom HTTPS webhooks.
                </CardDescription>
              </div>
              <Link
                href={`/dashboard/${org.slug}/settings/audit-streaming`}
                className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition-all hover:bg-primary/90 shadow-xs"
              >
                <span>Manage Streaming</span>
                <span aria-hidden="true">&rarr;</span>
              </Link>
            </div>
          </CardHeader>
        </Card>
        {/* Data & Retention Navigation Card (Task 149) */}
        <Card className="border-border/80 shadow-sm transition-all hover:border-primary/40">
          <CardHeader className="pb-4">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="space-y-1">
                <div className="flex items-center gap-2">
                  <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Database className="size-4" />
                  </span>
                  <CardTitle className="text-lg font-semibold">Data &amp; Retention</CardTitle>
                </div>
                <CardDescription>
                  View your organization&apos;s data footprint and manage retention. Owner-only
                  purge control included.
                </CardDescription>
              </div>
              <Link
                href={`/dashboard/${org.slug}/settings/data`}
                className="inline-flex items-center gap-1.5 self-start sm:self-auto rounded-lg bg-primary px-3.5 py-2 text-xs font-semibold text-primary-foreground transition-all hover:bg-primary/90 shadow-xs"
              >
                <span>Manage Data</span>
                <span aria-hidden="true">&rarr;</span>
              </Link>
            </div>
          </CardHeader>
        </Card>
        {/* Team Members Card */}
        <Card className="border-border/80 shadow-sm">
          <CardHeader className="pb-4">
            <div className="flex items-center gap-2">
              <Users className="size-5 text-primary" />
              <CardTitle className="text-lg font-semibold">Team Members & Permissions</CardTitle>
            </div>
            <CardDescription>
              Members can access repository codebases, dispatch agent workflows, and view execution
              telemetry.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <MembersTable
              orgId={org.id}
              orgSlug={org.slug}
              currentUserId={session.user.id}
              currentUserRole={currentUserRole}
              initialMembers={members}
            />
          </CardContent>
        </Card>
        {/* Danger Zone (Task 182: GDPR/CCPA Automated Deletion) */}
        <DangerZone orgId={org.id} orgSlug={org.slug} currentUserRole={currentUserRole} />
      </div>
    </div>
  );
}
