import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { ArrowRight, BookOpen } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import { listExploreRepos } from "@/lib/explore-repos";
import { ExploreResultsSkeleton, repositoryGrid } from "./explore-skeleton";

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
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-8 sm:px-8 sm:py-12">
        <header className="space-y-3 border-b border-border pb-6">
          <h1 className="text-display leading-tight font-semibold tracking-tight">
            Explore AI-Solvable Issues
          </h1>
          <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
            Public repositories with AI-scored issues. Sign-in is only required when you claim an
            issue — browsing is open to everyone.
          </p>
        </header>

        <Suspense fallback={<ExploreResultsSkeleton />}>
          <ExploreResults searchParams={searchParams} />
        </Suspense>
      </div>
    </div>
  );
}

async function ExploreResults({ searchParams }: ExplorePageProps) {
  const { query, difficulty, cards, nextCursor } = await listExploreRepos(await searchParams);

  return (
    <>
      <form
        method="get"
        className="grid gap-4 rounded-xl border border-border bg-surface p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,15rem)_auto] sm:items-end"
        data-testid="explore-search"
      >
        <div className="min-w-0 space-y-2">
          <label htmlFor="explore-query" className="block text-sm font-medium">
            Repository name
          </label>
          <Input
            nativeInput
            size="lg"
            id="explore-query"
            name="q"
            defaultValue={query}
            placeholder="Search by repo name…"
          />
        </div>
        <div className="min-w-0 space-y-2">
          <label htmlFor="explore-difficulty" className="block text-sm font-medium">
            Difficulty
          </label>
          {/* Keep native form submission and keyboard selection for the GET filter. */}
          <select
            id="explore-difficulty"
            name="difficulty"
            defaultValue={difficulty}
            className="h-10 w-full min-w-0 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface focus-visible:outline-hidden sm:h-9"
          >
            <option value="all">All difficulties</option>
            <option value="high">Has high-solvability issues</option>
          </select>
        </div>
        <Button type="submit" size="lg">
          Search
        </Button>
      </form>

      <div className={repositoryGrid} data-testid="explore-grid">
        {cards.map((repo) => (
          <Link
            key={repo.id}
            href={`/explore/${repo.id}`}
            className="group grid min-h-28 min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 rounded-xl border border-border p-4 hover:bg-surface focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-hidden"
          >
            <BookOpen aria-hidden className="mt-0.5 size-4 text-muted-foreground" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold wrap-anywhere group-hover:underline">
                  {repo.fullName}
                </span>
                {repo.isSponsored ? <Badge variant="secondary">Sponsored compute</Badge> : null}
              </div>
              <p className="mt-2 text-sm text-muted-foreground tabular-nums">
                {repo.openCount} open issues · {repo.solvable} AI-solvable
              </p>
              <p className="mt-1 text-xs text-muted-foreground tabular-nums">
                high {repo.breakdown.high} · med {repo.breakdown.medium} · low {repo.breakdown.low}
              </p>
            </div>
            <ArrowRight aria-hidden className="mt-0.5 size-4 text-muted-foreground" />
          </Link>
        ))}
        {cards.length === 0 ? (
          <EmptyState
            className="rounded-xl md:col-span-2 border border-border bg-surface"
            data-testid="explore-empty"
            title="No public repos match."
            description="Try a different search."
          />
        ) : null}
      </div>

      {nextCursor ? (
        <nav aria-label="Repository pages" className="flex justify-end border-t border-border pt-4">
          <Button
            variant="outline"
            aria-label="Next page"
            render={
              <Link
                href={{ pathname: "/explore", query: { q: query, difficulty, cursor: nextCursor } }}
              />
            }
          >
            Next page
          </Button>
        </nav>
      ) : null}
    </>
  );
}
