import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, issues, orgs, orgMemberships, repos, runs } from "@/db";
import { getServerSession } from "@/lib/auth";
import { RepoOverviewView } from "@/components/repos/repo-overview-view";

export const dynamic = "force-dynamic";

interface RepoOverviewPageProps {
  params: Promise<{
    slug: string;
    repoId: string;
  }>;
}

export async function generateMetadata({ params }: RepoOverviewPageProps): Promise<Metadata> {
  const { slug, repoId } = await params;
  return {
    title: `Repository | ${slug} | DevOrbit`,
    description: `Overview for repository ${repoId}.`,
  };
}

/**
 * Task 120 — repository detail hub. Any org member can view; role-gated
 * actions are handled in the view.
 */
export default async function RepoOverviewPage({ params }: RepoOverviewPageProps) {
  const { slug, repoId } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/repos/${repoId}`);
  }

  const [org] = await db
    .select({ id: orgs.id, name: orgs.name, slug: orgs.slug })
    .from(orgs)
    .where(eq(orgs.slug, slug))
    .limit(1);

  if (!org) {
    notFound();
  }

  const [userMembership] = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);

  if (!userMembership) {
    redirect("/dashboard");
  }

  const [repo] = await db
    .select({
      id: repos.id,
      fullName: repos.fullName,
      defaultBranch: repos.defaultBranch,
      isActive: repos.isActive,
      ingestionStatus: repos.ingestionStatus,
    })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, org.id)))
    .limit(1);

  if (!repo) {
    notFound();
  }

  const runCount = await db.$count(runs, eq(runs.repoId, repo.id));
  const openIssueCount = await db.$count(
    issues,
    and(eq(issues.repoId, repo.id), eq(issues.state, "open"))
  );

  return (
    <RepoOverviewView
      org={org}
      repo={{
        id: repo.id,
        fullName: repo.fullName,
        defaultBranch: repo.defaultBranch,
        isActive: repo.isActive,
        ingestionStatus: repo.ingestionStatus,
      }}
      userRole={userMembership.role}
      runCount={runCount}
      openIssueCount={openIssueCount}
    />
  );
}
