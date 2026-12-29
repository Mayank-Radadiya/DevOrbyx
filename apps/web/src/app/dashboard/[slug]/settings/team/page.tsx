import type React from "react";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { ChevronLeft } from "lucide-react";
import { db, orgs, orgMemberships, users, orgInvites, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import type { MemberWithUser } from "@/lib/validations/org";
import type { PendingInvite } from "@/lib/validations/invite";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { MembersTable } from "@/components/orgs/members-table";
import { PendingInvitesList } from "@/components/team/pending-invites-list";
import { TableSkeleton } from "@/components/settings/table-skeleton";

export const dynamic = "force-dynamic";

interface TeamSettingsPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: TeamSettingsPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Team & Members | ${slug} | DevOrbyx`,
    description: `Manage team members, roles, and access permissions for ${slug} on DevOrbyx.`,
  };
}

/**
 * Task 86 — slow member roster fetch isolated behind its own Suspense
 * boundary so the page shell and card headers render instantly.
 */
export async function TeamMembersSection({
  orgId,
  orgSlug,
  currentUserId,
  currentUserRole,
}: {
  orgId: string;
  orgSlug: string;
  currentUserId: string;
  currentUserRole: OrgRole;
}): Promise<React.ReactElement> {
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
    .where(eq(orgMemberships.orgId, orgId));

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
    <MembersTable
      orgId={orgId}
      orgSlug={orgSlug}
      currentUserId={currentUserId}
      currentUserRole={currentUserRole}
      initialMembers={members}
      showInvite={false}
    />
  );
}

/**
 * Task 86 — pending invites fetch behind its own Suspense boundary.
 * Tokens are never selected so they cannot leak into the client payload.
 */
export async function PendingInvitesSection({
  orgId,
  currentUserRole,
}: {
  orgId: string;
  currentUserRole: OrgRole;
}): Promise<React.ReactElement> {
  const rawInvites = await db
    .select({
      id: orgInvites.id,
      email: orgInvites.email,
      role: orgInvites.role,
      expiresAt: orgInvites.expiresAt,
      createdAt: orgInvites.createdAt,
    })
    .from(orgInvites)
    .where(eq(orgInvites.orgId, orgId));

  const pendingInvites: PendingInvite[] = rawInvites.map((i) => ({
    id: i.id,
    email: i.email,
    role: i.role as OrgRole,
    expiresAt: i.expiresAt,
    createdAt: i.createdAt,
    isExpired: new Date(i.expiresAt).getTime() <= Date.now(),
  }));

  return (
    <PendingInvitesList
      orgId={orgId}
      currentUserRole={currentUserRole}
      initialInvites={pendingInvites}
    />
  );
}

function TeamTableLoading({ invites = false }: { invites?: boolean }) {
  return (
    <div className="space-y-4" role="status">
      <span className="sr-only">
        {invites ? "Loading pending invitations" : "Loading active members"}
      </span>
      <Skeleton
        className={
          invites
            ? "ml-auto h-9 w-36 motion-reduce:animate-none"
            : "h-9 w-full max-w-sm motion-reduce:animate-none"
        }
      />
      <div
        aria-hidden="true"
        className="overflow-hidden rounded-[var(--radius-panel)] border border-border motion-reduce:[&_[data-slot=skeleton]]:animate-none"
      >
        <TableSkeleton columns={4} rows={3} />
      </div>
    </div>
  );
}

/** Shows the workspace roster and email invitations under the dashboard shell. */
export default async function TeamSettingsPage({ params }: TeamSettingsPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/settings/team`);
  }

  // 1. Fetch organization details
  const [org] = await db
    .select({
      id: orgs.id,
      name: orgs.name,
      slug: orgs.slug,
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
  const canManageInvites = hasRequiredRole(currentUserRole, "maintainer");

  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-8 px-4 py-6 sm:px-6 sm:py-8">
      <header className="space-y-3 border-b border-border pb-6">
        <Button
          variant="outline"
          size="sm"
          render={<Link href={`/dashboard/${org.slug}/settings`} />}
        >
          <ChevronLeft aria-hidden="true" />
          Organization settings
        </Button>
        <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-[2rem]">
          Team settings
        </h1>
        <p className="max-w-prose wrap-anywhere text-sm text-muted-foreground">
          Manage members, roles, and invitations for {org.name}.
        </p>
      </header>

      <section aria-labelledby="active-members-heading" className="min-w-0 space-y-4">
        <div className="space-y-1">
          <h2 id="active-members-heading" className="text-xl font-semibold">
            Active Members
          </h2>
          <p className="text-sm text-muted-foreground">
            View who has access to this workspace and which role they hold.
          </p>
        </div>
        <Suspense fallback={<TeamTableLoading />}>
          <TeamMembersSection
            orgId={org.id}
            orgSlug={org.slug}
            currentUserId={session.user.id}
            currentUserRole={currentUserRole}
          />
        </Suspense>
      </section>

      {canManageInvites && (
        <section
          aria-labelledby="pending-invitations-heading"
          className="min-w-0 space-y-4 border-t border-border pt-6"
        >
          <div className="space-y-1">
            <h2 id="pending-invitations-heading" className="text-xl font-semibold">
              Pending Invitations
            </h2>
            <p className="text-sm text-muted-foreground">
              Review email invitations and their expiration dates.
            </p>
          </div>
          <Suspense fallback={<TeamTableLoading invites />}>
            <PendingInvitesSection orgId={org.id} currentUserRole={currentUserRole} />
          </Suspense>
        </section>
      )}
    </div>
  );
}
