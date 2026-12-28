import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { and, desc, eq } from "drizzle-orm";
import { Building2, ChevronRight, ListTodo } from "lucide-react";
import { db, issues, orgs, repos } from "@/db";
import { Badge } from "@/components/ui/badge";
import { parseSolvability } from "@/lib/solvability";
import { ClaimButton } from "@/components/explore/claim-button";

export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ repoId: string }>;
}): Promise<Metadata> {
  const { repoId } = await params;
  return {
    title: `Claim an Issue | ${repoId.slice(0, 8)} | DevOrbyx`,
    description: "Browse AI-solvable issues and claim one to start an agent run.",
  };
}

/**
 * Task 167 — Public issue view for claiming. No auth required to view;
 * ClaimButton redirects to sign-in (GitHub OAuth) when unauthenticated.
 * Private/inactive repos 404 identically (no existence leak).
 */
export default async function ExploreRepoPage({ params }: { params: Promise<{ repoId: string }> }) {
  const { repoId } = await params;

  const [repo] = await db
    .select({
      id: repos.id,
      orgId: repos.orgId,
      fullName: repos.fullName,
      isActive: repos.isActive,
      isPrivate: repos.isPrivate,
      isSponsored: repos.isSponsored,
    })
    .from(repos)
    .where(eq(repos.id, repoId))
    .limit(1);

  if (!repo || repo.isPrivate || !repo.isActive) {
    notFound();
  }

  const [org] = await db
    .select({ slug: orgs.slug })
    .from(orgs)
    .where(eq(orgs.id, repo.orgId))
    .limit(1);

  const rows = await db
    .select({
      id: issues.id,
      githubIssueNumber: issues.githubIssueNumber,
      title: issues.title,
      state: issues.state,
      assigneeGithubUsername: issues.assigneeGithubUsername,
      aiSolvability: issues.aiSolvability,
      updatedAt: issues.updatedAt,
    })
    .from(issues)
    .where(and(eq(issues.repoId, repo.id), eq(issues.state, "open")))
    .orderBy(desc(issues.updatedAt))
    .limit(100);

  const solvable = rows
    .map((row) => ({ ...row, solvability: parseSolvability(row.aiSolvability) }))
    .filter((row) => row.solvability !== null);

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-4xl space-y-6">
        <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground text-sm">
            <Link href="/explore" className="hover:text-foreground transition-colors">
              <span className="flex items-center gap-1.5">
                <Building2 className="size-4" />
                <span>Explore</span>
              </span>
            </Link>
            <ChevronRight className="size-3.5 text-muted-foreground/60" />
            <span className="font-mono">{repo.fullName}</span>
          </div>
          <h1 className="flex flex-wrap items-center gap-2.5 text-2xl font-bold tracking-tight text-foreground">
            <ListTodo className="size-6" />
            <span>Claim an issue</span>
            {repo.isSponsored ? <Badge variant="secondary">Sponsored compute</Badge> : null}
          </h1>
          <p className="max-w-2xl text-muted-foreground text-sm">
            Claiming assigns the issue to you and starts plan generation through the full governance
            flow — a maintainer must approve before any code runs.
            {org ? (
              <>
                {" "}
                Maintainers:{" "}
                <Link
                  href={`/dashboard/${org.slug}/repos/${repo.id}/issues`}
                  className="underline hover:text-foreground"
                >
                  open in dashboard
                </Link>
                .
              </>
            ) : null}
          </p>
        </div>

        <ul className="space-y-3" data-testid="claim-issue-list">
          {solvable.map((issue) => (
            <li
              key={issue.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/60 p-4"
            >
              <div className="min-w-0">
                <p className="font-medium text-sm">
                  <span className="mr-2 font-mono text-muted-foreground">
                    #{issue.githubIssueNumber}
                  </span>
                  {issue.title}
                </p>
                <div className="mt-1 flex flex-wrap items-center gap-2">
                  <Badge variant="secondary" className="font-mono text-xs">
                    AI: {issue.solvability?.score}
                  </Badge>
                  {issue.assigneeGithubUsername ? (
                    <Badge variant="outline" className="text-xs">
                      claimed by @{issue.assigneeGithubUsername}
                    </Badge>
                  ) : null}
                </div>
              </div>
              <ClaimButton issueId={issue.id} claimed={issue.assigneeGithubUsername !== null} />
            </li>
          ))}
        </ul>

        {solvable.length === 0 ? (
          <p className="text-muted-foreground text-sm" data-testid="claim-empty">
            No AI-scored open issues on this repo yet.
          </p>
        ) : null}
      </div>
    </div>
  );
}
