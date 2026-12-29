import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { db, ciFailures, issues, orgs, orgMemberships, repos, runs } from "@/db";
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
    title: `Repository | ${slug} | DevOrbyx`,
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
      ingestionError: repos.ingestionError,
      updatedAt: repos.updatedAt,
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

  // Task 120: triage-badged open issues + recent runs for the hub page.
  const openIssues = await db
    .select({
      id: issues.id,
      number: issues.githubIssueNumber,
      title: issues.title,
      aiTriage: issues.aiTriage,
    })
    .from(issues)
    .where(and(eq(issues.repoId, repo.id), eq(issues.state, "open")))
    .orderBy(desc(issues.updatedAt))
    .limit(5);

  const recentRuns = await db
    .select({ id: runs.id, status: runs.status, createdAt: runs.createdAt })
    .from(runs)
    .where(eq(runs.repoId, repo.id))
    .orderBy(desc(runs.createdAt))
    .limit(5);

  // Task 185: unresolved external CI failures for the "Fix with DevOrbyx" CTA.
  const unresolvedCiFailures = await db
    .select({
      id: ciFailures.id,
      eventType: ciFailures.eventType,
      jobName: ciFailures.jobName,
      commitSha: ciFailures.commitSha,
      branchName: ciFailures.branchName,
      logUrl: ciFailures.logUrl,
      status: ciFailures.status,
      createdAt: ciFailures.createdAt,
    })
    .from(ciFailures)
    .where(and(eq(ciFailures.repoId, repo.id), eq(ciFailures.status, "unresolved")))
    .orderBy(desc(ciFailures.createdAt))
    .limit(10);

  return (
    <RepoOverviewView
      org={org}
      repo={{
        id: repo.id,
        fullName: repo.fullName,
        defaultBranch: repo.defaultBranch,
        isActive: repo.isActive,
        ingestionStatus: repo.ingestionStatus,
        ingestionError: repo.ingestionError,
        updatedAt: repo.updatedAt.toISOString(),
      }}
      userRole={userMembership.role}
      runCount={runCount}
      openIssueCount={openIssueCount}
      openIssues={openIssues.map((i) => ({
        id: i.id,
        number: i.number,
        title: i.title,
        classification: i.aiTriage?.classification ?? null,
        difficulty: i.aiTriage?.difficulty ?? null,
        confidence: i.aiTriage?.confidence ?? null,
      }))}
      recentRuns={recentRuns.map((r) => ({
        id: r.id,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
      }))}
      ciFailures={unresolvedCiFailures.map((f) => ({
        id: f.id,
        eventType: f.eventType,
        jobName: f.jobName,
        commitSha: f.commitSha,
        branchName: f.branchName,
        logUrl: f.logUrl,
        status: f.status,
        createdAt: f.createdAt.toISOString(),
      }))}
    />
  );
}
