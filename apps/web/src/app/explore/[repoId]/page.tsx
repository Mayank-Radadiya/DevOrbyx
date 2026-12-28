import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { and, desc, eq } from "drizzle-orm";
import { ChevronRight } from "lucide-react";
import { db, issues, orgs, repos } from "@/db";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { parseSolvability } from "@/lib/solvability";
import { ClaimButton } from "@/components/explore/claim-button";
import { ExploreIssuesSkeleton } from "../explore-skeleton";

export const dynamic = "force-dynamic";

/** Supplies the public claim page metadata for the requested repository. */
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

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-8 sm:px-8 sm:py-12">
        <header className="space-y-3 border-b border-border pb-6">
          <nav aria-label="Breadcrumb">
            <ol className="flex min-w-0 items-start gap-2 text-sm text-muted-foreground">
              <li className="shrink-0">
                <Link
                  href="/explore"
                  className="rounded-sm underline underline-offset-4 hover:text-foreground"
                >
                  Explore
                </Link>
              </li>
              <li aria-current="page" className="flex min-w-0 items-start gap-2">
                <ChevronRight aria-hidden className="mt-1 size-3.5 shrink-0" />
                <span className="wrap-anywhere">{repo.fullName}</span>
              </li>
            </ol>
          </nav>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <h1 className="text-display leading-tight font-semibold tracking-tight">
              Claim an issue
            </h1>
            {repo.isSponsored ? <Badge variant="secondary">Sponsored compute</Badge> : null}
          </div>
          <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
            Claiming assigns the issue to you and starts plan generation through the full governance
            flow — a maintainer must approve before any code runs.
            {org ? (
              <>
                {" "}
                Maintainers:{" "}
                <Link
                  href={`/dashboard/${org.slug}/repos/${repo.id}/issues`}
                  className="rounded-sm font-medium text-foreground underline underline-offset-4"
                >
                  open in dashboard
                </Link>
                .
              </>
            ) : null}
          </p>
        </header>

        <Suspense fallback={<ExploreIssuesSkeleton />}>
          <IssueList repoId={repo.id} />
        </Suspense>
      </div>
    </div>
  );
}

async function IssueList({ repoId }: { repoId: string }) {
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
    .where(and(eq(issues.repoId, repoId), eq(issues.state, "open")))
    .orderBy(desc(issues.updatedAt))
    .limit(100);

  const solvable = rows
    .map((row) => ({ ...row, solvability: parseSolvability(row.aiSolvability) }))
    .filter((row) => row.solvability !== null);

  return (
    <>
      <ul
        hidden={solvable.length === 0}
        className="divide-y divide-border rounded-xl border border-border"
        data-testid="claim-issue-list"
      >
        {solvable.map((issue) => (
          <li
            key={issue.id}
            className="flex flex-col items-start gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="min-w-0 space-y-2">
              <p className="text-sm font-medium wrap-anywhere">
                <span className="mr-2 font-mono text-muted-foreground tabular-nums">
                  #{issue.githubIssueNumber}
                </span>
                {issue.title}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary" className="text-xs tabular-nums">
                  AI: {issue.solvability?.score}
                </Badge>
                {issue.assigneeGithubUsername ? (
                  <Badge
                    variant="outline"
                    className="h-auto min-w-0 py-0.5 text-xs wrap-anywhere whitespace-normal"
                  >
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
        <EmptyState
          className="rounded-xl border border-border bg-surface"
          data-testid="claim-empty"
          title="No AI-scored open issues on this repo yet."
          description="Browse other repositories using the Explore link."
        />
      ) : null}
    </>
  );
}
