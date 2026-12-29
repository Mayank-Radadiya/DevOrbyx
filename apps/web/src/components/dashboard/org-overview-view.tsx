"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { RepoStatusBadge } from "@/components/repos/repo-status-badge";
import { getRunStatusMeta } from "@/lib/runs/status-meta";
import { cn } from "@/lib/utils";
import {
  OrgOverviewMetrics,
  OverviewMetricsSkeleton,
  type MetricsSummary,
} from "@/components/dashboard/org-overview-metrics";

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

export interface ActivatedRepo {
  id: string;
  fullName: string;
  ingestionStatus: string;
}

export interface RecentRun {
  id: string;
  status: string;
  createdAt: string;
  repoId: string;
  issueTitle: string | null;
}

const rowLink =
  "flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2 hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";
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
    <Card render={<section />} className="min-w-0 bg-background">
      <h2 className="border-b border-border px-4 py-3 text-base font-semibold">{title}</h2>
      <ul className="divide-y divide-border" data-testid={testId}>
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

/** Displays workspace metrics, activated repositories and recent runs. */
export function OrgOverviewView({
  orgId,
  slug,
  activatedRepos = [],
  recentRuns = [],
}: {
  orgId: string;
  slug: string;
  activatedRepos?: ActivatedRepo[];
  recentRuns?: RecentRun[];
}) {
  const [summary, setSummary] = useState<MetricsSummary | null>(null);
  const [repos, setRepos] = useState<TopRepo[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const [mRes, rRes] = await Promise.all([
          fetch(`/api/orgs/${orgId}/metrics?days=30`),
          fetch(`/api/orgs/${orgId}/metrics/top-repos`),
        ]);
        if (!mRes.ok || !rRes.ok) throw new Error("Failed to load metrics");
        const mJson = (await mRes.json()) as MetricsPayload;
        const rJson = (await rRes.json()) as TopReposPayload;
        if (cancelled) return;
        setSummary(mJson.summary ?? {});
        setRepos(rJson.mostActive ?? []);
        setError(null);
      } catch {
        if (!cancelled) setError("Metrics unavailable.");
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [orgId]);

  const hasMetricsData =
    summary !== null && ((summary.totalPrReviews ?? 0) > 0 || (repos?.length ?? 0) > 0);

  return (
    <div className="grid min-w-0 gap-6 lg:gap-8">
      {error ? (
        <Alert variant="destructive" data-testid="overview-error">
          <AlertDescription>
            <p className="font-medium">{error}</p>
            <p>Reload the page to try again.</p>
          </AlertDescription>
        </Alert>
      ) : summary === null || repos === null ? (
        <OverviewMetricsSkeleton />
      ) : (
        <OrgOverviewMetrics summary={summary} />
      )}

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

      {recentRuns.length > 0 && (
        <OverviewList title="Recent runs" testId="overview-recent-runs">
          {recentRuns.map((r) => {
            const { label, variant } = getRunStatusMeta(r.status);
            return (
              <li key={r.id}>
                <Link
                  href={`/dashboard/${slug}/repos/${r.repoId}/runs/${r.id}`}
                  className={rowLink}
                >
                  <span className={rowLabel}>
                    {r.issueTitle || "Run"}
                    <time
                      dateTime={r.createdAt}
                      className="block text-xs text-muted-foreground tabular-nums"
                    >
                      {new Date(r.createdAt).toLocaleString()}
                    </time>
                  </span>
                  <Badge
                    variant={variant === "destructive" ? "error" : "outline"}
                    size="sm"
                    className={rowBadge}
                  >
                    {label}
                  </Badge>
                </Link>
              </li>
            );
          })}
        </OverviewList>
      )}

      {hasMetricsData && repos && repos.length > 0 && (
        <OverviewList title="Most active repositories" testId="overview-top-repos">
          {repos.map((r) => (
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

      {!hasMetricsData && activatedRepos.length === 0 && (
        <Card>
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
    </div>
  );
}
