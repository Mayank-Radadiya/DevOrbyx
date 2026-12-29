import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { and, desc, eq } from "drizzle-orm";
import { db, issues, orgs, repos } from "@/db";
import { parseSolvability } from "@/lib/solvability";
import { ExploreIssuesSkeleton } from "../explore-skeleton";
import { ClaimIssueList, ExploreRepoView } from "./explore-repo-view";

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
    <ExploreRepoView repo={repo} orgSlug={org?.slug}>
      <Suspense fallback={<ExploreIssuesSkeleton />}>
        <IssueList repoId={repo.id} />
      </Suspense>
    </ExploreRepoView>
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

  return <ClaimIssueList issues={solvable} />;
}
