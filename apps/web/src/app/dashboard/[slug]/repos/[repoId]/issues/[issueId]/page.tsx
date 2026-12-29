import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db, issues, orgs, orgMemberships, repos } from "@/db";
import { getServerSession } from "@/lib/auth";
import { IssueDetailView } from "@/components/issues/issue-detail-view";

export const dynamic = "force-dynamic";

interface IssueDetailPageProps {
  params: Promise<{
    slug: string;
    repoId: string;
    issueId: string;
  }>;
}

export async function generateMetadata({ params }: IssueDetailPageProps): Promise<Metadata> {
  const { issueId } = await params;
  return { title: `Issue ${issueId.slice(0, 8)} | DevOrbyx` };
}

const DECIDER_FREE_ROLES = new Set(["owner", "maintainer", "contributor"]);

/** Loads the issue and its role-gated planning action. */
export default async function IssueDetailPage({ params }: IssueDetailPageProps) {
  const { slug, repoId, issueId } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/repos/${repoId}/issues/${issueId}`);
  }

  const [org] = await db.select().from(orgs).where(eq(orgs.slug, slug)).limit(1);
  if (!org) notFound();

  const [membership] = await db
    .select({ role: orgMemberships.role })
    .from(orgMemberships)
    .where(and(eq(orgMemberships.orgId, org.id), eq(orgMemberships.userId, session.user.id)))
    .limit(1);
  if (!membership) redirect("/dashboard");

  const [repo] = await db
    .select({ id: repos.id, fullName: repos.fullName })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, org.id)))
    .limit(1);
  if (!repo) notFound();

  const [issue] = await db
    .select()
    .from(issues)
    .where(and(eq(issues.id, issueId), eq(issues.repoId, repo.id)))
    .limit(1);
  if (!issue) notFound();

  const canStartRun =
    DECIDER_FREE_ROLES.has(membership.role) && repo.fullName !== null && issue.state === "open";

  return (
    <IssueDetailView
      issue={issue}
      orgId={org.id}
      slug={slug}
      repoId={repoId}
      hasNamedRepo={repo.fullName !== null}
      canStartRun={canStartRun}
    />
  );
}
