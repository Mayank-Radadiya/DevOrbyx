import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, repos, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { GitHubSettingsView } from "@/components/settings/github-settings-view";
import { WorkspaceSettingsFrame } from "@/components/settings/workspace-settings-frame";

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
    title: `GitHub App Integration | ${slug}`,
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

  const isOwner = currentUserRole === "owner";

  return (
    <WorkspaceSettingsFrame org={org} path="github" role={currentUserRole}>
      <GitHubSettingsView org={org} orgRepos={orgRepos} isOwner={isOwner} sync={sync} />
    </WorkspaceSettingsFrame>
  );
}
