import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import {
  db,
  dependencyVulnerabilities,
  orgMemberships,
  orgs,
  repos,
  type DependencyVulnerability,
  type OrgRole,
} from "@/db";
import { getServerSession } from "@/lib/auth";
import { hasRequiredRole } from "@/lib/rbac";
import { RepoDependenciesView } from "@/components/dependencies/repo-dependencies-view";

export const dynamic = "force-dynamic";

interface RepoDependenciesPageProps {
  params: Promise<{
    slug: string;
    repoId: string;
  }>;
}

export async function generateMetadata({ params }: RepoDependenciesPageProps): Promise<Metadata> {
  const { slug } = await params;
  return {
    title: `Dependency Vulnerabilities (SCA) | ${slug} | DevOrbyx`,
    description: `Software Composition Analysis and CVE vulnerability scanning for repository dependencies.`,
  };
}

/**
 * Task 131 — Software Composition Analysis (SCA) Dashboard Page.
 * Displays all detected dependency vulnerabilities from lockfiles and Google OSV.
 */
export default async function RepoDependenciesPage({ params }: RepoDependenciesPageProps) {
  const { slug, repoId } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/repos/${repoId}/dependencies`);
  }

  // 1. Fetch organization
  const [org] = await db
    .select({ id: orgs.id, name: orgs.name, slug: orgs.slug })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  // 2. Fetch membership
  const [userMembership] = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!userMembership) {
    redirect("/dashboard");
  }

  // 3. Fetch repository
  const [repo] = await db
    .select({ id: repos.id, fullName: repos.fullName, isActive: repos.isActive })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, org.id)))
    .limit(1);

  if (!repo) {
    notFound();
  }

  const currentUserRole = userMembership.role as OrgRole;
  const canEdit = hasRequiredRole(currentUserRole, "contributor");

  // 4. Fetch all vulnerabilities for this repo
  const rows = await db
    .select()
    .from(dependencyVulnerabilities)
    .where(eq(dependencyVulnerabilities.repoId, repo.id))
    .orderBy(desc(dependencyVulnerabilities.createdAt));

  const initialVulnerabilities: DependencyVulnerability[] = rows;

  return (
    <RepoDependenciesView
      initialVulnerabilities={initialVulnerabilities}
      orgSlug={slug}
      repoId={repoId}
      canEdit={canEdit}
    />
  );
}
