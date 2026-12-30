import type { ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { ClaimButton } from "@/components/explore/claim-button";
import { PublicFooter, publicFocus } from "@/components/marketing/public-footer";
import { PublicHeader } from "@/components/marketing/public-header";
import { PageHeader } from "@/components/redesign/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import type { SolvabilityScore } from "@/lib/solvability";
import { cn } from "@/lib/utils";

interface ExploreRepoViewProps {
  repo: { id: string; fullName: string; isSponsored: boolean };
  orgSlug?: string;
  children: ReactNode;
}

interface ClaimIssue {
  id: string;
  githubIssueNumber: number;
  title: string;
  assigneeGithubUsername: string | null;
  solvability: { score: SolvabilityScore } | null;
}

/** Shows the public claim flow with the workspace destination set apart. */
export function ExploreRepoView({ repo, orgSlug, children }: ExploreRepoViewProps) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-text">
      <a
        href="#claim-content"
        className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:start-4 focus-visible:top-2 focus-visible:z-60 focus-visible:rounded-lg focus-visible:bg-bg focus-visible:px-4 focus-visible:py-2"
      >
        Skip to main content
      </a>
      <PublicHeader />
      <div
        id="claim-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-6xl flex-1 scroll-mt-16 space-y-8 px-4 py-10 sm:px-6 sm:py-14 xl:px-8"
      >
        <PageHeader
          className="gap-4 pb-6"
          breadcrumb={
            <ol className="flex min-w-0 items-start gap-2 text-caption text-text-muted">
              <li className="shrink-0">
                <Link href="/explore" className={cn("rounded-md underline underline-offset-4 hover:text-text", publicFocus)}>
                  Explore
                </Link>
              </li>
              <li aria-current="page" className="flex min-w-0 items-start gap-2">
                <ChevronRight aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                <span className="wrap-anywhere" translate="no">{repo.fullName}</span>
              </li>
            </ol>
          }
          title="Claim an issue"
          description="Sign in with GitHub to claim an issue. Claiming assigns it to you and starts plan generation. A maintainer must approve the plan before any code runs."
        />

        <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <section aria-labelledby="claim-issues-heading" className="min-w-0 space-y-3">
            <h2 id="claim-issues-heading" className="text-section font-medium tracking-tight">AI-scored open issues</h2>
            {children}
          </section>
          {repo.isSponsored || orgSlug ? (
            <aside className="min-w-0 space-y-3 rounded-xl border border-hairline bg-surface p-4 sm:p-6">
              <h2 className="text-body font-medium">Repository details</h2>
              {repo.isSponsored ? <Badge variant="outline">Sponsored compute</Badge> : null}
              {orgSlug ? (
                <div className="space-y-2">
                  <p className="text-caption text-text-muted">For workspace members</p>
                  <Button
                    variant="outline"
                    className="min-h-(--target) max-w-full whitespace-normal"
                    render={<Link href={`/dashboard/${orgSlug}/repos/${repo.id}/issues`} />}
                  >
                    Open in dashboard
                    <ArrowUpRight aria-hidden="true" className="size-4" />
                  </Button>
                </div>
              ) : null}
            </aside>
          ) : null}
        </div>
      </div>
      <PublicFooter />
    </div>
  );
}

/** Lists eligible issues while preserving the existing claim action and assignee state. */
export function ClaimIssueList({ issues }: { issues: ClaimIssue[] }) {
  return (
    <>
      <ul
        hidden={issues.length === 0}
        className="divide-y divide-hairline rounded-xl border border-hairline"
        data-testid="claim-issue-list"
      >
        {issues.map((issue) => (
          <li key={issue.id} className="grid min-w-0 gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div className="min-w-0 space-y-2">
              <p className="text-ui font-medium wrap-anywhere">
                <span className="me-2 font-mono text-caption text-text-muted tabular-nums">
                  #{issue.githubIssueNumber}
                </span>
                {issue.title}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">AI: {issue.solvability?.score}</Badge>
                {issue.assigneeGithubUsername ? (
                  <Badge variant="outline" className="h-auto min-w-0 shrink py-0.5 wrap-anywhere whitespace-normal">
                    claimed by @{issue.assigneeGithubUsername}
                  </Badge>
                ) : null}
              </div>
            </div>
            <ClaimButton issueId={issue.id} claimed={issue.assigneeGithubUsername !== null} />
          </li>
        ))}
      </ul>

      {issues.length === 0 ? (
        <EmptyState
          className="rounded-xl border border-hairline bg-surface"
          data-testid="claim-empty"
          heading="h3"
          title="No AI-scored open issues on this repo yet."
          description="Browse other repositories using the Explore link."
        />
      ) : null}
    </>
  );
}
