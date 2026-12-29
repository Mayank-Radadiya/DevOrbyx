import { WorkspaceSettingsTools } from "@/components/settings/workspace-settings-tools";
import { WorkspaceSettingsIntegrations } from "@/components/settings/workspace-settings-integrations";
import { WorkspaceSettingsFrame } from "@/components/settings/workspace-settings-frame";
import { Suspense } from "react";
import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, users, slackInstallations, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import type { MemberWithUser } from "@/lib/validations/org";
import { Skeleton } from "@/components/ui/skeleton";
import { MembersTable } from "@/components/orgs/members-table";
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
    title: `Settings & Members | ${slug}`,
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
    <WorkspaceSettingsFrame org={org} path="" role={currentUserRole}>
      <Suspense fallback={<SettingsDetailsLoading />}>
        <SettingsDetails
          org={org}
          currentUserRole={currentUserRole}
          currentUserId={session.user.id}
        />
      </Suspense>

      <WorkspaceSettingsTools orgSlug={org.slug} role={currentUserRole} />
      {/* Danger Zone (Task 182: GDPR/CCPA Automated Deletion) */}
      <DangerZone orgId={org.id} orgSlug={org.slug} currentUserRole={currentUserRole} />
    </WorkspaceSettingsFrame>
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
      <div className="space-y-4 border-t border-hairline pt-6" aria-hidden="true">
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
        <h2 id="settings-members-heading" className="text-section font-medium tracking-tight">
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
      <WorkspaceSettingsIntegrations
        org={org}
        currentUserRole={currentUserRole}
        slackInstallation={slackInstallation ?? null}
        githubAppSlug={process.env.NEXT_PUBLIC_GITHUB_APP_SLUG}
      />
    </>
  );
}
