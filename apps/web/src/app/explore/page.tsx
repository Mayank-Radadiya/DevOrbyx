import type { Metadata } from "next";
import Link from "next/link";
import { and, desc, eq, ilike } from "drizzle-orm";
import { Compass } from "lucide-react";
import { db, issues, repos } from "@/db";
import { Badge } from "@/components/ui/badge";
import { parseSolvability } from "@/lib/solvability";
import { matchesRepoSearch } from "@/lib/claim";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Explore AI-Solvable Issues | DevOrbit",
  description:
    "Discover public repositories with AI-solvable issues. No sign-in required to browse.",
};

const PAGE_SIZE = 50;

/**
 * Task 166 — Public repo discovery. No auth required to view.
 * Only active, non-private repos are listed (opt-in boundary: isPrivate=false).
 * Search is by repo name only — there is no language column on repos.
 */
export default async function ExplorePage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; difficulty?: string }>;
}) {
  const { q = "", difficulty = "all" } = await searchParams;
  const query = q.slice(0, 100);

  const repoRows = await db
    .select({
      id: repos.id,
      fullName: repos.fullName,
      isSponsored: repos.isSponsored,
    })
    .from(repos)
    .where(
      and(
        eq(repos.isActive, true),
        eq(repos.isPrivate, false),
        query ? ilike(repos.fullName, `%${query.replace(/[%_\\]/g, "")}%`) : undefined
      )
    )
    .orderBy(desc(repos.updatedAt))
    .limit(PAGE_SIZE);

  // Per-repo open-issue counts + difficulty breakdown from ai_solvability JSONB.
  const cards = await Promise.all(
    repoRows.map(async (repo) => {
      const openIssues = await db
        .select({ aiSolvability: issues.aiSolvability })
        .from(issues)
        .where(and(eq(issues.repoId, repo.id), eq(issues.state, "open")))
        .limit(500);
      const breakdown = { high: 0, medium: 0, low: 0, unscored: 0 };
      for (const row of openIssues) {
        const parsed = parseSolvability(row.aiSolvability);
        if (!parsed) breakdown.unscored += 1;
        else breakdown[parsed.score] += 1;
      }
      const solvable = breakdown.high + breakdown.medium + breakdown.low;
      return { ...repo, openCount: openIssues.length, solvable, breakdown };
    })
  );

  const visible = cards.filter(
    (c) =>
      (difficulty === "high" ? c.breakdown.high > 0 : true) && matchesRepoSearch(c.fullName, query)
  );

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight text-foreground">
            <Compass className="size-6" />
            <span>Explore AI-Solvable Issues</span>
          </h1>
          <p className="max-w-2xl text-muted-foreground text-sm">
            Public repositories with AI-scored issues. Sign-in is only required when you claim an
            issue — browsing is open to everyone.
          </p>
        </div>

        <form method="get" className="flex flex-wrap gap-2" data-testid="explore-search">
          <input
            name="q"
            defaultValue={query}
            placeholder="Search by repo name…"
            className="w-64 rounded-lg border border-border bg-background px-3 py-1.5 text-sm"
          />
          <select
            name="difficulty"
            defaultValue={difficulty}
            className="rounded-lg border border-border bg-background px-3 py-1.5 text-sm"
          >
            <option value="all">All difficulties</option>
            <option value="high">Has high-solvability issues</option>
          </select>
          <button
            type="submit"
            className="rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-accent"
          >
            Search
          </button>
        </form>

        <div className="grid gap-4 sm:grid-cols-2" data-testid="explore-grid">
          {visible.map((repo) => (
            <Link
              key={repo.id}
              href={`/explore/${repo.id}`}
              className="rounded-xl border border-border/60 p-4 hover:bg-accent/50 transition-colors"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono font-medium text-sm">{repo.fullName}</span>
                {repo.isSponsored ? <Badge variant="secondary">Sponsored compute</Badge> : null}
              </div>
              <p className="mt-2 text-muted-foreground text-sm">
                {repo.openCount} open issues · {repo.solvable} AI-solvable
              </p>
              <p className="mt-1 font-mono text-muted-foreground text-xs">
                high {repo.breakdown.high} · med {repo.breakdown.medium} · low {repo.breakdown.low}
              </p>
            </Link>
          ))}
        </div>

        {visible.length === 0 ? (
          <p className="text-muted-foreground text-sm" data-testid="explore-empty">
            No public repos match. Try a different search.
          </p>
        ) : null}
      </div>
    </div>
  );
}
