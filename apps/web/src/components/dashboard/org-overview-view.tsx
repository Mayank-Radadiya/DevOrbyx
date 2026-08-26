"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Activity, DollarSign, GitPullRequest, ShieldAlert, TrendingUp } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { RepoStatusBadge } from "@/components/repos/repo-status-badge";
import { RunStatusBadge } from "@/components/runs/run-status-badge";

interface MetricsSummary {
  totalRuns?: number;
  prsOpened?: number;
  spendThisMonth?: number;
  totalPrReviews?: number;
  approvedPrs?: number;
  overallAiApprovalRate?: number;
  totalGuardrailViolations?: number;
  criticalViolations?: number;
}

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

  if (error) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="overview-error">
        {error}
      </p>
    );
  }

  if (summary === null || repos === null) {
    return (
      <div className="grid gap-4 sm:grid-cols-3" data-testid="overview-loading">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
    );
  }

  const stats = [
    {
      label: "Total runs",
      value: (summary.totalRuns ?? 0).toLocaleString(),
      icon: Activity,
      testid: "stat-total-runs",
    },
    {
      label: "PRs opened",
      value: (summary.prsOpened ?? 0).toLocaleString(),
      icon: GitPullRequest,
      testid: "stat-prs-opened",
    },
    {
      label: "Spend this month",
      value: `$${(summary.spendThisMonth ?? 0).toFixed(4)}`,
      icon: DollarSign,
      testid: "stat-spend-month",
    },
    {
      label: "PR reviews (30d)",
      value: summary.totalPrReviews ?? 0,
      icon: GitPullRequest,
      testid: "stat-total-reviews",
    },
    {
      label: "AI approval rate",
      value: `${summary.overallAiApprovalRate ?? 0}%`,
      icon: TrendingUp,
      testid: "stat-approval-rate",
    },
    {
      label: "Critical violations",
      value: summary.criticalViolations ?? 0,
      icon: ShieldAlert,
      testid: "stat-critical-violations",
    },
  ];

  const hasData = (summary.totalPrReviews ?? 0) > 0 || repos.length > 0;

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-3" data-testid="overview-stats">
        {" "}
        {stats.map(({ label, value, icon: Icon, testid }) => (
          <Card key={testid}>
            <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">{label}</CardTitle>
              <Icon className="size-4 text-muted-foreground" />
            </CardHeader>
            <CardContent>
              <p className="font-mono text-2xl font-bold" data-testid={testid}>
                {value}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      {!hasData ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-10 text-center">
            <p className="text-sm font-medium">No activity yet</p>
            <p className="max-w-sm text-sm text-muted-foreground">
              Connect a repository and run DevOrbit to see review and guardrail metrics here.
            </p>
            <Link
              href={`/dashboard/${slug}/repos/connect`}
              className="mt-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
            >
              Connect a repository
            </Link>
          </CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Most active repositories</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2" data-testid="overview-top-repos">
              {repos.length === 0 ? (
                <p className="text-sm text-muted-foreground">No repository metrics yet.</p>
              ) : (
                repos.map((r) => (
                  <Link
                    key={r.repoId}
                    href={`/dashboard/${slug}/repos/${r.repoId}`}
                    className="flex items-center justify-between rounded-lg border border-border/60 px-3 py-2 transition-colors hover:bg-accent"
                  >
                    <span className="truncate font-mono text-sm">{r.fullName ?? r.repoName}</span>
                    <Badge variant="outline" className="font-mono">
                      {(r.totalPrReviews ?? 0).toLocaleString()} reviews
                    </Badge>
                  </Link>
                ))
              )}
            </CardContent>
          </Card>

          {activatedRepos.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Activated repositories</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2" data-testid="overview-activated-repos">
                {activatedRepos.map((r) => (
                  <Link
                    key={r.id}
                    href={`/dashboard/${slug}/repos/${r.id}`}
                    className="flex items-center justify-between rounded-lg border border-border/60 px-3 py-2 transition-colors hover:bg-accent"
                  >
                    <span className="truncate font-mono text-sm">{r.fullName}</span>
                    <RepoStatusBadge status={r.ingestionStatus} />
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}

          {recentRuns.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Recent runs</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2" data-testid="overview-recent-runs">
                {recentRuns.map((r) => {
                  const href = `/dashboard/${slug}/repos/${r.repoId}/runs/${r.id}`;
                  return (
                    <Link
                      key={r.id}
                      href={href}
                      className="flex items-center justify-between gap-3 rounded-lg border border-border/60 px-3 py-2 transition-colors hover:bg-accent"
                    >
                      <span className="min-w-0 flex-1 truncate text-sm">
                        {r.issueTitle || "Run"}
                        <span className="ml-2 font-mono text-xs text-muted-foreground">
                          {new Date(r.createdAt).toLocaleString()}
                        </span>
                      </span>
                      <RunStatusBadge status={r.status} />
                    </Link>
                  );
                })}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  );
}
