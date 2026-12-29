"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { RepoStatusBadge } from "@/components/repos/repo-status-badge";
import { cn } from "@/lib/utils";
import {
  OrgOverviewMetrics,
  OverviewMetricsSkeleton,
  type MetricsSummary,
} from "@/components/dashboard/org-overview-metrics";
import { OrgOverviewHeading } from "./org-overview-frame";
import { OrgOverviewSections, type OverviewBilling } from "./org-overview-sections";
import { groupOverviewRuns, type RecentRun } from "./org-overview-run";

interface MetricsPayload {
  summary?: MetricsSummary;
}

interface TopRepo {
  repoId?: string;
  repoName?: string;
  fullName?: string;
  totalPrReviews?: number;
  criticalViolations?: number;
}

interface TopReposPayload {
  mostActive?: TopRepo[];
}

/** An active repository included in the overview loader’s recent slice. */
export interface ActivatedRepo {
  id: string;
  fullName: string;
  ingestionStatus: string;
}

export type { RecentRun } from "./org-overview-run";

const rowLink =
  "flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 hover:bg-surface-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";
const rowLabel = "min-w-0 flex-[1_1_12rem] wrap-anywhere";
const rowBadge = "h-auto min-h-6 max-w-full px-2 py-1 text-start whitespace-normal sm:h-auto";
const repoStatusTones: Partial<Record<string, string>> = {
  ready: "border-success text-success dark:text-success",
  completed: "border-success text-success dark:text-success",
  partial_success: "border-warning text-warning dark:text-warning",
  failed: "border-danger text-danger dark:text-danger",
  error: "border-danger text-danger dark:text-danger",
};

function OverviewList({
  title,
  testId,
  children,
}: {
  title: string;
  testId: string;
  children: ReactNode;
}) {
  return (
    <Card render={<section />} variant="outline" className="min-w-0 bg-panel">
      <h2 className="border-b border-hairline px-4 py-3 text-ui font-medium">{title}</h2>
      <ul className="divide-y divide-hairline" data-testid={testId}>
        {children}
      </ul>
    </Card>
  );
}

function OverviewRepoStatus({ status }: { status: string }) {
  // Keep the shared badge's ingestion labels and selectors with overview tokens.
  return (
    <RepoStatusBadge
      status={status}
      ingestingOnPending
      className={cn(
        rowBadge,
        "animate-none border-input bg-surface font-sans text-xs text-foreground dark:text-foreground [&>svg]:text-current motion-reduce:[&>svg]:animate-none",
        repoStatusTones[status]
      )}
    />
  );
}

async function readMetrics<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("Failed to load metrics");
  return (await response.json()) as T;
}

/** Displays scoped run triage and the existing workspace metrics. */
export function OrgOverviewView({
  orgId,
  orgName,
  slug,
  activatedRepos = [],
  recentRuns = [],
  costsHref,
  billing,
}: {
  orgId: string;
  orgName?: string;
  slug: string;
  activatedRepos?: ActivatedRepo[];
  recentRuns?: RecentRun[];
  costsHref?: string;
  billing?: OverviewBilling;
}) {
  const [metrics, setMetrics] = useState<{
    summary?: MetricsSummary;
    repos?: TopRepo[];
    hasError: boolean;
  } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const url = `/api/orgs/${orgId}/metrics`;
    void Promise.allSettled([
      readMetrics<MetricsPayload>(`${url}?days=30`, controller.signal),
      readMetrics<TopReposPayload>(`${url}/top-repos`, controller.signal),
    ]).then(([metricsResult, reposResult]) => {
      if (controller.signal.aborted) return;
      setMetrics({
        summary:
          metricsResult.status === "fulfilled" ? (metricsResult.value.summary ?? {}) : undefined,
        repos:
          reposResult.status === "fulfilled" ? (reposResult.value.mostActive ?? []) : undefined,
        hasError: metricsResult.status === "rejected" || reposResult.status === "rejected",
      });
    });
    return () => controller.abort();
  }, [orgId]);

  const summary = metrics?.summary;
  const topRepos = metrics?.repos ?? [];
  const hasMetricsData = (summary?.totalPrReviews ?? 0) > 0 || topRepos.length > 0;
  const runs = groupOverviewRuns(recentRuns);
  const repoNames = new Map(activatedRepos.map(({ id, fullName }) => [id, fullName]));
  const waiting = runs.waiting.length;
  const running = runs.running.length;
  const currentState = recentRuns.length
    ? `Among the latest ${recentRuns.length} ${recentRuns.length === 1 ? "run" : "runs"}, ${waiting} ${waiting === 1 ? "needs" : "need"} approval and ${running} ${running === 1 ? "is" : "are"} in progress.`
    : "There are no recent runs in active repositories.";

  return (
    <>
      <OrgOverviewHeading orgName={orgName} summary={currentState} />
      <OrgOverviewSections
        slug={slug}
        runs={runs}
        recentRuns={recentRuns}
        repoNames={repoNames}
        spend={summary?.spendThisMonth}
        billing={billing}
        costsHref={costsHref}
        isLoadingSpend={metrics === null}
      />

      {activatedRepos.length > 0 && (
        <OverviewList title="Activated repositories" testId="overview-activated-repos">
          {activatedRepos.map((r) => (
            <li key={r.id}>
              <Link href={`/dashboard/${slug}/repos/${r.id}`} className={rowLink}>
                <span className={rowLabel}>{r.fullName}</span>
                <OverviewRepoStatus status={r.ingestionStatus} />
              </Link>
            </li>
          ))}
        </OverviewList>
      )}

      {metrics === null && <OverviewMetricsSkeleton />}
      {metrics?.hasError && (
        <Alert variant="destructive" data-testid="overview-error">
          <AlertDescription>
            <p className="font-medium">Metrics unavailable.</p>
            <p>Reload the page to try again.</p>
          </AlertDescription>
        </Alert>
      )}
      {summary && <OrgOverviewMetrics summary={summary} />}

      {topRepos.length > 0 && (
        <OverviewList title="Most active repositories" testId="overview-top-repos">
          {topRepos.map((r) => (
            <li key={r.repoId}>
              <Link href={`/dashboard/${slug}/repos/${r.repoId}`} className={rowLink}>
                <span className={rowLabel}>{r.fullName ?? r.repoName}</span>
                <Badge variant="outline" size="sm" className={cn(rowBadge, "tabular-nums")}>
                  {(r.totalPrReviews ?? 0).toLocaleString()} reviews
                </Badge>
              </Link>
            </li>
          ))}
        </OverviewList>
      )}

      {!hasMetricsData && activatedRepos.length === 0 && recentRuns.length === 0 && (
        <Card variant="outline" className="bg-panel">
          <EmptyState
            title="No activity yet"
            description="Connect a repository and run DevOrbyx to see review and guardrail metrics here."
            action={
              <Button render={<Link href={`/dashboard/${slug}/repos/connect`} />}>
                Connect a repository
              </Button>
            }
          />
        </Card>
      )}
    </>
  );
}
