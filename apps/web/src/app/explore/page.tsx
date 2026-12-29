import type { Metadata } from "next";
import { Suspense } from "react";
import { listExploreRepos } from "@/lib/explore-repos";
import { ExploreResultsSkeleton } from "./explore-skeleton";
import { ExploreResultsView, ExploreView } from "./explore-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Explore AI-Solvable Issues | DevOrbyx",
  description:
    "Discover public repositories with AI-solvable issues. No sign-in required to browse.",
};

type ExplorePageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Lists public repositories and lets visitors search before choosing a repository. */
export default function ExplorePage({ searchParams }: ExplorePageProps) {
  return (
    <ExploreView>
      <Suspense fallback={<ExploreResultsSkeleton />}>
        <ExploreResults searchParams={searchParams} />
      </Suspense>
    </ExploreView>
  );
}

async function ExploreResults({ searchParams }: ExplorePageProps) {
  const results = await listExploreRepos(await searchParams);
  return <ExploreResultsView {...results} />;
}
