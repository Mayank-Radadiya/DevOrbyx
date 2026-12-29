import { PageHeader } from "@/components/redesign/page-header";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { and, count, desc, eq } from "drizzle-orm";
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
  searchParams: Promise<{
    page?: string;
  }>;
}

export async function generateMetadata({ params }: RepoIssuesPageProps): Promise<Metadata> {
  const { slug, repoId } = await params;
  return {
    title: `Repo Issues | ${slug} | DevOrbyx`,
    description: `GitHub issues with AI triage for repository ${repoId}.`,
  };
}

/**
 * Task 66 — Issues list view. Read-only; visible to any org member (viewer+).
 * Data is fetched server-side; filters/expansion are client-side.
 */
export default async function RepoIssuesPage({ params, searchParams }: RepoIssuesPageProps) {
  const { slug, repoId } = await params;
  const { page: pageParam } = await searchParams;
  const PAGE_SIZE = 50;
  const page = Math.max(1, Number.parseInt(pageParam ?? "1", 10) || 1);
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

  // Server-side pagination past the old 200-row hard cap.
  const [{ total }] = await db
    .select({ total: count() })
    .from(issues)
    .where(eq(issues.repoId, repo.id));

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);

  const rows = await db
    .select()
    .from(issues)
    .where(eq(issues.repoId, repo.id))
    .orderBy(desc(issues.updatedAt))
    .limit(PAGE_SIZE)
    .offset((safePage - 1) * PAGE_SIZE);

  const issueRows: RepoIssueRow[] = rows.map((row) => ({
    id: row.id,
    githubIssueNumber: row.githubIssueNumber,
    title: row.title,
    state: row.state,
    authorGithubUsername: row.authorGithubUsername,
    labels: row.labels,
    aiTriage: row.aiTriage,
    aiSolvability: row.aiSolvability,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));

  return (
    <div className="min-w-0 px-4 py-6 sm:px-8">
      <div className="mx-auto min-w-0 max-w-6xl space-y-5">
        <PageHeader
          title="Issues"
          description="GitHub issues with AI triage classification and priority."
          action={!repo.isActive ? <Badge variant="destructive">Inactive</Badge> : undefined}
        />

        <RepoIssuesView issues={issueRows} orgId={org.id} orgSlug={org.slug} repoId={repo.id} />

        {totalPages > 1 ? (
          <div
            className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-4"
            data-testid="issues-pagination"
          >
            <p className="text-sm text-muted-foreground">
              Page {safePage} of {totalPages} · {total} issues
            </p>
            <div className="flex gap-2">
              {safePage > 1 ? (
                <Link
                  href={`/dashboard/${slug}/repos/${repoId}/issues?page=${safePage - 1}`}
                  className="inline-flex min-h-[var(--target)] items-center rounded-md border border-hairline px-3 text-ui hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  Previous
                </Link>
              ) : null}
              {safePage < totalPages ? (
                <Link
                  href={`/dashboard/${slug}/repos/${repoId}/issues?page=${safePage + 1}`}
                  className="inline-flex min-h-[var(--target)] items-center rounded-md border border-hairline px-3 text-ui hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  Next
                </Link>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
