import type React from "react";
import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { Users, Settings, Building2, ChevronLeft, MailX } from "lucide-react";
import { db, orgs, orgMemberships, users, orgInvites, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import type { MemberWithUser } from "@/lib/validations/org";
import type { PendingInvite } from "@/lib/validations/invite";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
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
            <Link
              href={`/dashboard/${org.slug}/settings`}
              className="flex items-center gap-1.5 hover:text-foreground transition-colors"
            >
              <Settings className="size-4" />
              <span>Settings</span>
            </Link>
            <span>/</span>
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <Users className="size-4" />
              <span>Team</span>
            </span>
          </div>

          <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2">
                <span>Team & Member Management</span>
                <Badge variant="secondary" className="font-mono text-xs font-normal">
                  {org.slug}
                </Badge>
              </h1>
              <p className="text-muted-foreground text-sm">
                Manage roles, permissions, and active memberships for {org.name}.
              </p>
            </div>

            <Link
              href={`/dashboard/${org.slug}/settings`}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
            >
              <ChevronLeft className="size-3.5" />
              <span>Back to Organization Settings</span>
            </Link>
          </div>
        </div>

        {/* Team Members Card */}
        <Card className="border-border/80 shadow-sm">
          <CardHeader className="pb-4">
            <div className="flex items-center gap-2">
              <Users className="size-5 text-primary" />
              <CardTitle className="text-lg font-semibold">Active Members</CardTitle>
            </div>
            <CardDescription>
              Assign roles or remove members. Maintainers and Owners have elevated permissions to
              manage team access.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Suspense fallback={<TableSkeleton columns={4} />}>
              <TeamMembersSection
                orgId={org.id}
                orgSlug={org.slug}
                currentUserId={session.user.id}
                currentUserRole={currentUserRole}
              />
            </Suspense>
          </CardContent>
        </Card>

        {/* Pending Invitations Card */}
        {canManageInvites && (
          <Card className="border-border/80 shadow-sm">
            <CardHeader className="pb-4">
              <div className="flex items-center gap-2">
                <MailX className="size-5 text-primary" />
                <CardTitle className="text-lg font-semibold">Pending Invitations</CardTitle>
              </div>
              <CardDescription>Email invitations that have not been accepted yet.</CardDescription>
            </CardHeader>
            <CardContent>
              <Suspense fallback={<TableSkeleton columns={4} />}>
                <PendingInvitesSection orgId={org.id} currentUserRole={currentUserRole} />
              </Suspense>
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
