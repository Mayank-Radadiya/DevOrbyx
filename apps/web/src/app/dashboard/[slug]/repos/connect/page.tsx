import type { Metadata } from "next";
import { redirect, notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, orgs, orgMemberships, type OrgRole } from "@/db";
import { getServerSession } from "@/lib/auth";
import { RepoConnectView } from "@/components/repos/repo-connect-view";

export const dynamic = "force-dynamic";

interface RepoConnectPageProps {
  params: Promise<{
    slug: string;
  }>;
}

export async function generateMetadata({ params }: RepoConnectPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Connect Repositories | ${slug} | DevOrbyx`,
    description: `Connect, activate, and monitor codebase ingestion for ${slug} on DevOrbyx.`,
  };
}

export default async function RepoConnectPage({ params }: RepoConnectPageProps) {
  const { slug } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/repos/connect`);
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

  // 2. Check current user's membership and role in this organization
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

  return (
    <RepoConnectView
      orgId={org.id}
      orgSlug={org.slug}
      orgName={org.name}
      githubInstallationId={org.githubInstallationId}
      currentUserRole={currentUserRole}
    />
  );
}
