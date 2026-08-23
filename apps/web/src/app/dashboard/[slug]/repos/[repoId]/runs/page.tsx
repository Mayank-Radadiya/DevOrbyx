import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { Building2, ChevronRight, Play } from "lucide-react";
import { db, orgs, orgMemberships, repos, runs } from "@/db";
import { getServerSession } from "@/lib/auth";
import { Badge } from "@/components/ui/badge";
import { RunsListView, type RunListItem } from "@/components/repos/runs-list-view";

export const dynamic = "force-dynamic";

interface RepoRunsPageProps {
  params: Promise<{
    slug: string;
    repoId: string;
  }>;
}

export async function generateMetadata({ params }: RepoRunsPageProps): Promise<Metadata> {
  const { slug, repoId } = await params;
  return {
    title: `Agent Runs | ${slug} | DevOrbit`,
    description: `AI agent runs for repository ${repoId}.`,
  };
}

/**
 * Task 68 companion — repo runs list. Any org member can view; contributors+
 * can start runs.
 */
export default async function RepoRunsPage({ params }: RepoRunsPageProps) {
  const { slug, repoId } = await params;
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

  // ponytail: hard cap of 100 runs shown; paginate if repos exceed this
  const rows = await db
    .select({
      id: runs.id,
      status: runs.status,
      createdAt: runs.createdAt,
    })
    .from(runs)
    .where(eq(runs.repoId, repo.id))
    .orderBy(desc(runs.createdAt))
    .limit(100);

  const runRows: RunListItem[] = rows.map((row) => ({
    id: row.id,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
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

        <RunsListView
          orgId={org.id}
          repoId={repo.id}
          orgSlug={org.slug}
          initialRuns={runRows}
          canStart={canStart && repo.isActive}
        />
      </div>
    </div>
  );
}
