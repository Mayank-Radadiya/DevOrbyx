import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq, sql } from "drizzle-orm";
import { db, issues, orgs, orgMemberships, repos, runStatusEnum, runs, users } from "@/db";
import { getServerSession } from "@/lib/auth";
import { RunsListView, type RunListItem } from "@/components/repos/runs-list-view";
import { RunsListHeader } from "@/components/repos/runs-list-header";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 25;

interface RepoRunsPageProps {
  params: Promise<{
    slug: string;
    repoId: string;
  }>;
  searchParams: Promise<{ page?: string; status?: string }>;
}

export async function generateMetadata({ params }: RepoRunsPageProps): Promise<Metadata> {
  const { slug, repoId } = await params;
  return {
    title: `Agent Runs | ${slug} | DevOrbyx`,
    description: `AI agent runs for repository ${repoId}.`,
  };
}

/**
 * Task 68 companion — repo runs list. Any org member can view; contributors+
 * can start runs. Server-side filtering + pagination; the client view polls
 * router.refresh() every 10s so live runs advance without a manual reload.
 */
export default async function RepoRunsPage({ params, searchParams }: RepoRunsPageProps) {
  const { slug, repoId } = await params;
  const { page: pageParam, status: statusParam } = await searchParams;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/repos/${repoId}/runs`);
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
    .select({ id: repos.id, fullName: repos.fullName, isActive: repos.isActive })
    .from(repos)
    .where(and(eq(repos.id, repoId), eq(repos.orgId, org.id)))
    .limit(1);

  if (!repo) {
    notFound();
  }

  const validStatuses = runStatusEnum.enumValues;
  const statusFilter = validStatuses.includes(statusParam as (typeof validStatuses)[number])
    ? (statusParam as (typeof validStatuses)[number])
    : null;

  const scope = statusFilter
    ? and(eq(runs.repoId, repo.id), eq(runs.status, statusFilter))
    : eq(runs.repoId, repo.id);

  const [{ total }] = await db
    .select({ total: sql<number>`count(*)::int` })
    .from(runs)
    .where(scope);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(Math.max(parseInt(pageParam ?? "1", 10) || 1, 1), totalPages);

  const rows = await db
    .select({
      id: runs.id,
      status: runs.status,
      createdAt: runs.createdAt,
      updatedAt: runs.updatedAt,
      totalCost: runs.totalCost,
      prUrl: runs.prUrl,
      prNumber: runs.prNumber,
      issueTitle: issues.title,
      actorUsername: users.githubUsername,
    })
    .from(runs)
    .leftJoin(issues, eq(runs.issueId, issues.id))
    .leftJoin(users, eq(runs.triggeredByUserId, users.id))
    .where(scope)
    .orderBy(desc(runs.createdAt))
    .limit(PAGE_SIZE)
    .offset((page - 1) * PAGE_SIZE);

  const runRows: RunListItem[] = rows.map((row) => ({
    id: row.id,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    issueTitle: row.issueTitle ?? null,
    actorUsername: row.actorUsername ?? null,
    totalCost: row.totalCost != null ? String(row.totalCost) : null,
    prUrl: row.prUrl,
    prNumber: row.prNumber,
    durationMs:
      row.createdAt && row.updatedAt ? row.updatedAt.getTime() - row.createdAt.getTime() : null,
  }));

  const role = userMembership.role;
  const canStart = role === "owner" || role === "maintainer" || role === "contributor";

  return (
    <div className="mx-auto grid w-full min-w-0 max-w-6xl gap-5 px-4 py-6 sm:px-8">
      <RunsListHeader org={org} repo={repo} canStart={canStart && repo.isActive} />
      <RunsListView
        initialRuns={runRows}
        asOf={new Date().toISOString()}
        statuses={validStatuses}
        activeStatus={statusFilter}
        page={page}
        totalPages={totalPages}
        total={total}
        basePath={`/dashboard/${org.slug}/repos/${repo.id}/runs`}
      />
    </div>
  );
}
