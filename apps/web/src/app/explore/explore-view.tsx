import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowRight, BookOpen, Search } from "lucide-react";
import { PublicFooter, publicFocus } from "@/components/marketing/public-footer";
import { PublicHeader } from "@/components/marketing/public-header";
import { PageHeader } from "@/components/redesign/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/input";
import type { listExploreRepos } from "@/lib/explore-repos";
import { cn } from "@/lib/utils";

type ExploreResults = Awaited<ReturnType<typeof listExploreRepos>>;

export const exploreSearchLayout =
  "grid gap-3 rounded-xl border border-hairline bg-surface p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)_auto] sm:items-end";
export const exploreGridLayout =
  "grid grid-cols-1 gap-px overflow-clip rounded-xl border border-hairline bg-hairline md:grid-cols-2";

/** Places repository search and results inside the public navigation. */
export function ExploreView({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-text">
      <a
        href="#explore-content"
        className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:start-4 focus-visible:top-2 focus-visible:z-60 focus-visible:rounded-lg focus-visible:bg-bg focus-visible:px-4 focus-visible:py-2"
      >
        Skip to main content
      </a>
      <PublicHeader />
      <div
        id="explore-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-6xl flex-1 scroll-mt-16 space-y-6 px-4 py-10 sm:px-6 sm:py-14 xl:px-8"
      >
        <PageHeader
          className="border-0 pb-0"
          title="Explore AI-Solvable Issues"
          description="Find public repositories with AI-scored issues. Browse freely and sign in when you’re ready to claim an issue."
        />
        {children}
      </div>
      <PublicFooter />
    </div>
  );
}

/** Renders the GET filters and one page of public repository links. */
export function ExploreResultsView({ query, difficulty, cards, nextCursor }: ExploreResults) {
  return (
    <div className="space-y-6">
      <form method="get" className={exploreSearchLayout} data-testid="explore-search">
        <div className="min-w-0 space-y-2">
          <label htmlFor="explore-query" className="block text-caption font-medium">
            Repository name
          </label>
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute start-3 top-1/2 z-10 size-4 -translate-y-1/2 text-text-muted"
            />
            <Input
              nativeInput
              type="search"
              id="explore-query"
              name="q"
              defaultValue={query}
              autoComplete="off"
              spellCheck={false}
              placeholder="Search by repo name…"
              className="h-(--target) [&>input]:h-full [&>input]:ps-9"
            />
          </div>
        </div>
        <div className="min-w-0 space-y-2">
          <label htmlFor="explore-difficulty" className="block text-caption font-medium">
            Difficulty
          </label>
          <select
            id="explore-difficulty"
            name="difficulty"
            defaultValue={difficulty}
            className={cn(
              "h-(--target) w-full min-w-0 rounded-lg border border-input bg-bg px-3 text-body text-text sm:text-ui",
              publicFocus
            )}
          >
            <option value="all">All difficulties</option>
            <option value="high">Has high-solvability issues</option>
          </select>
        </div>
        <Button type="submit" size="lg" className="h-(--target)">
          Search
        </Button>
      </form>

      <div data-testid="explore-grid">
        {cards.length ? (
          <div className={exploreGridLayout}>
            {cards.map((repo) => (
              <Link
                key={repo.id}
                href={`/explore/${repo.id}`}
                className="group relative grid min-h-28 min-w-0 scroll-mt-16 grid-cols-[auto_minmax(0,1fr)_auto] gap-3 bg-bg p-4 hover:bg-surface-hover focus-visible:z-10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring md:last:odd:col-span-2"
              >
                <BookOpen aria-hidden="true" className="mt-0.5 size-4 text-text-muted" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-ui font-medium wrap-anywhere group-hover:underline" translate="no">
                      {repo.fullName}
                    </span>
                    {repo.isSponsored ? <Badge variant="secondary">Sponsored compute</Badge> : null}
                  </div>
                  <p className="mt-1 text-caption text-text-muted tabular-nums">
                    {repo.openCount} open issues · {repo.solvable} AI-solvable
                  </p>
                  <p className="mt-1 text-meta text-text-muted tabular-nums">
                    high {repo.breakdown.high} · med {repo.breakdown.medium} · low {repo.breakdown.low}
                  </p>
                </div>
                <ArrowRight aria-hidden="true" className="mt-0.5 size-4 text-text-muted" />
              </Link>
            ))}
          </div>
        ) : (
          <EmptyState
            className="rounded-xl border border-hairline bg-surface"
            data-testid="explore-empty"
            title="No public repos match."
            description="Try a different search or clear your filters to see all public repositories."
            action={query || difficulty !== "all" ? (
              <Button variant="outline" render={<Link href="/explore" />} className="min-h-(--target)">
                Clear filters
              </Button>
            ) : undefined}
          />
        )}
      </div>

      {nextCursor ? (
        <nav aria-label="Repository pages" className="flex justify-end">
          <Button
            variant="outline"
            aria-label="Next page"
            className="min-h-(--target)"
            render={
              <Link
                href={{ pathname: "/explore", query: { q: query, difficulty, cursor: nextCursor } }}
              />
            }
          >
            Next page
            <ArrowRight aria-hidden="true" className="size-4" />
          </Button>
        </nav>
      ) : null}
    </div>
  );
}
