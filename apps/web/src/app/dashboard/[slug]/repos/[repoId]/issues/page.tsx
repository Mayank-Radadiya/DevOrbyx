import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { Building2, ChevronRight, ListTodo } from "lucide-react";
import { db, issues, orgs, orgMemberships, repos } from "@/db";
import { getServerSession } from "@/lib/auth";
import { Badge } from "@/components/ui/badge";
import { RepoIssuesView, type RepoIssueRow } from "@/components/repos/repo-issues-view";

export const dynamic = "force-dynamic";

interface RepoIssuesPageProps {
  params: Promise<{
    slug: string;
    repoId: string;
  }>;
}

export async function generateMetadata({ params }: RepoIssuesPageProps): Promise<Metadata> {
  const { slug, repoId } = await params;
  return {
    title: `Repo Issues | ${slug} | DevOrbit`,
    description: `GitHub issues with AI triage for repository ${repoId}.`,
  };
}

/**
 * Task 66 — Issues list view. Read-only; visible to any org member (viewer+).
 * Data is fetched server-side; filters/expansion are client-side.
 */
export default async function RepoIssuesPage({ params }: RepoIssuesPageProps) {
  const { slug, repoId } = await params;
  const session = await getServerSession();

  if (!session?.user?.id) {
    redirect(`/sign-in?callbackUrl=/dashboard/${slug}/repos/${repoId}/issues`);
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

  // ponytail: hard cap of 200 issues; paginate if repos exceed this
  const rows = await db
    .select()
    .from(issues)
    .where(eq(issues.repoId, repo.id))
    .orderBy(desc(issues.updatedAt))
    .limit(200);

  const issueRows: RepoIssueRow[] = rows.map((row) => ({
    id: row.id,
    githubIssueNumber: row.githubIssueNumber,
    title: row.title,
    state: row.state,
    authorGithubUsername: row.authorGithubUsername,
    labels: row.labels,
    aiTriage: row.aiTriage,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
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
            <span className="font-mono">{repo.fullName}</span>
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <ListTodo className="size-4" />
              <span>Issues</span>
            </span>
          </div>

          <div>
            <h1 className="flex flex-wrap items-center gap-2.5 text-2xl font-bold tracking-tight text-foreground">
              <span>Issues</span>
              <Badge variant="secondary" className="font-mono text-xs font-normal">
                {repo.fullName}
              </Badge>
              {!repo.isActive && <Badge variant="destructive">Inactive</Badge>}
            </h1>
            <p className="max-w-2xl text-muted-foreground text-sm">
              GitHub issues with AI triage classification and priority.
            </p>
          </div>
        </div>

        <RepoIssuesView issues={issueRows} />
      </div>
    </div>
  );
}
