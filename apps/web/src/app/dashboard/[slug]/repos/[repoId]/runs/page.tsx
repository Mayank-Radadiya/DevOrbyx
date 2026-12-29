import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq, sql } from "drizzle-orm";
import { Building2, ChevronRight, Play } from "lucide-react";
import { db, issues, orgs, orgMemberships, repos, runStatusEnum, runs, users } from "@/db";
import { getServerSession } from "@/lib/auth";
import { Badge } from "@/components/ui/badge";
import { RunsListView, type RunListItem } from "@/components/repos/runs-list-view";
import { StartRunWizard } from "@/components/runs/start-run-wizard";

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
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
            <Link
              href={`/dashboard/${org.slug}`}
              className="flex items-center gap-1.5 hover:text-foreground transition-colors"
            >
              <Building2 className="size-4" />
              <span>{org.name}</span>
            </Link>
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <Link
              href={`/dashboard/${org.slug}/repos/${repo.id}`}
              className="font-mono hover:text-foreground transition-colors"
            >
              {repo.fullName}
            </Link>
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <Play className="size-4" />
              <span>Runs</span>
            </span>
          </div>

          <div>
            <h1 className="flex flex-wrap items-center gap-2.5 text-2xl font-bold tracking-tight text-foreground">
              <span>Agent Runs</span>
              <Badge variant="secondary" className="font-mono text-xs font-normal">
                {repo.fullName}
              </Badge>
              {!repo.isActive && <Badge variant="destructive">Inactive</Badge>}
            </h1>
            <p className="max-w-2xl text-muted-foreground text-sm">
              Autonomous agent executions with plan review and approval gates.
            </p>
          </div>
        </div>

        {canStart && repo.isActive && (
          <div className="flex justify-end">
            <StartRunWizard orgId={org.id} slug={org.slug} repoId={repo.id} />
          </div>
        )}

        <RunsListView
          orgId={org.id}
          repoId={repo.id}
          orgSlug={org.slug}
          initialRuns={runRows}
          canStart={canStart && repo.isActive}
          statuses={validStatuses}
          activeStatus={statusFilter}
          page={page}
          totalPages={totalPages}
          total={total}
          basePath={`/dashboard/${org.slug}/repos/${repo.id}/runs`}
        />
      </div>
    </div>
  );
}
