"use client";

import Link from "next/link";
import { ShieldAlert, Trophy, ExternalLink } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

export interface TopRepoActiveItem {
  repoId: string;
  repoName: string;
  fullName: string;
  totalPrReviews: number;
  approvedPrs: number;
  aiApprovalRate: number;
  totalGuardrailViolations: number;
  criticalViolations: number;
}

export interface TopRepoViolationItem {
  repoId: string;
  repoName: string;
  fullName: string;
  criticalViolations: number;
  totalGuardrailViolations: number;
  totalPrReviews: number;
  aiApprovalRate: number;
}

export interface OrgLeaderboardsProps {
  orgSlug: string;
  mostActive: TopRepoActiveItem[];
  mostViolations: TopRepoViolationItem[];
  isLoading?: boolean;
}

/** Ranks repositories by review activity and security risk. */
export function OrgLeaderboards({
  orgSlug,
  mostActive = [],
  mostViolations = [],
  isLoading = false,
}: OrgLeaderboardsProps) {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2" data-testid="org-leaderboards">
      {/* 1. Most Active Repositories */}
      <Card variant="outline" className="min-w-0">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex size-8 items-center justify-center rounded-lg bg-surface text-primary">
                <Trophy className="size-4" />
              </div>
              <div>
                <CardTitle role="heading" aria-level={2} className="text-section leading-snug">
                  Most Active Repositories
                </CardTitle>
                <CardDescription className="text-caption">
                  Top codebases by AI pull request review volume
                </CardDescription>
              </div>
            </div>
            <Badge variant="outline" className="tabular-nums text-xs">
              Top 5
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="min-w-0" data-testid="leaderboard-most-active">
            <Table
              className="tabular-nums"
              render={
                <div
                  role="region"
                  tabIndex={0}
                  aria-label="Most active repositories"
                  className="focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                />
              }
            >
              <TableCaption className="sr-only">
                Repositories ranked by AI pull request review volume.
              </TableCaption>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-12 text-center text-xs">#</TableHead>
                  <TableHead className="text-xs">Repository</TableHead>
                  <TableHead className="text-right tabular-nums text-xs">PR Reviews</TableHead>
                  <TableHead className="text-right tabular-nums text-xs">Approved</TableHead>
                  <TableHead className="text-right tabular-nums text-xs">Approval Rate</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 3 }).map((_, i) => (
                    <TableRow key={`skeleton-active-${i}`}>
                      <TableCell className="text-center tabular-nums text-xs text-muted-foreground">
                        {i + 1}
                      </TableCell>
                      <TableCell>
                        <div className="h-4 w-28 max-w-full motion-safe:animate-pulse rounded bg-border" />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <div className="ml-auto h-4 w-10 motion-safe:animate-pulse rounded bg-border" />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <div className="ml-auto h-4 w-10 motion-safe:animate-pulse rounded bg-border" />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <div className="ml-auto h-4 w-12 motion-safe:animate-pulse rounded bg-border" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : mostActive.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={5}
                      className="py-8 text-center text-sm text-muted-foreground"
                    >
                      <EmptyState
                        title="No repository activity recorded for this period."
                        heading="h3"
                      />
                    </TableCell>
                  </TableRow>
                ) : (
                  mostActive.map((repo, index) => (
                    <TableRow
                      key={repo.repoId}
                      className="group hover:bg-background"
                      data-testid={`row-most-active-${repo.repoId}`}
                    >
                      <TableCell className="text-center tabular-nums text-xs font-semibold text-muted-foreground">
                        {index + 1}
                      </TableCell>
                      <TableCell className="font-medium">
                        <Link
                          href={`/dashboard/${orgSlug}/repos/${repo.repoId}`}
                          data-testid={`repo-link-${repo.repoId}`}
                          className="flex max-w-[180px] items-center gap-1.5 rounded-sm font-medium text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring sm:max-w-[220px]"
                        >
                          <span className="min-w-0 truncate" title={repo.fullName}>{repo.fullName}</span>
                          <ExternalLink className="size-3 shrink-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 motion-safe:transition-opacity duration-(--duration-press)" />
                        </Link>
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-sm font-semibold text-foreground">
                        {repo.totalPrReviews.toLocaleString("en-US")}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                        {repo.approvedPrs.toLocaleString("en-US")}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <Badge
                          variant="outline"
                          className={`tabular-nums text-xs ${
                            repo.aiApprovalRate >= 80
                              ? "border-success bg-surface text-success"
                              : repo.aiApprovalRate >= 50
                                ? "border-warning bg-surface text-warning"
                                : "border-danger bg-surface text-danger"
                          }`}
                        >
                          {`${repo.aiApprovalRate.toFixed(1)}%`}
                        </Badge>
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* 2. Highest Security Risk Repositories */}
      <Card variant="outline" className="min-w-0">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <div className="flex size-8 items-center justify-center rounded-lg bg-surface text-danger">
                <ShieldAlert className="size-4" />
              </div>
              <div>
                <CardTitle role="heading" aria-level={2} className="text-section leading-snug">
                  Security Risk Leaderboard
                </CardTitle>
                <CardDescription className="text-caption">
                  Codebases with the highest critical guardrail violations
                </CardDescription>
              </div>
            </div>
            <Badge variant="outline" className="tabular-nums text-xs">
              Top 5
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="min-w-0" data-testid="leaderboard-most-violations">
            <Table
              className="tabular-nums"
              render={
                <div
                  role="region"
                  tabIndex={0}
                  aria-label="Security risk leaderboard"
                  className="focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                />
              }
            >
              <TableCaption className="sr-only">
                Repositories ranked by critical guardrail violations.
              </TableCaption>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-12 text-center text-xs">#</TableHead>
                  <TableHead className="text-xs">Repository</TableHead>
                  <TableHead className="text-right tabular-nums text-xs">
                    Critical Violations
                  </TableHead>
                  <TableHead className="text-right tabular-nums text-xs">
                    Total Violations
                  </TableHead>
                  <TableHead className="text-right tabular-nums text-xs">PR Volume</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 3 }).map((_, i) => (
                    <TableRow key={`skeleton-violations-${i}`}>
                      <TableCell className="text-center tabular-nums text-xs text-muted-foreground">
                        {i + 1}
                      </TableCell>
                      <TableCell>
                        <div className="h-4 w-28 max-w-full motion-safe:animate-pulse rounded bg-border" />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <div className="ml-auto h-4 w-10 motion-safe:animate-pulse rounded bg-border" />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <div className="ml-auto h-4 w-10 motion-safe:animate-pulse rounded bg-border" />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <div className="ml-auto h-4 w-12 motion-safe:animate-pulse rounded bg-border" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : mostViolations.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={5}
                      className="py-8 text-center text-sm text-muted-foreground"
                    >
                      <EmptyState
                        title="No guardrail violations recorded across any repository."
                        heading="h3"
                      />
                    </TableCell>
                  </TableRow>
                ) : (
                  mostViolations.map((repo, index) => (
                    <TableRow
                      key={repo.repoId}
                      className="group hover:bg-background"
                      data-testid={`row-most-violations-${repo.repoId}`}
                    >
                      <TableCell className="text-center tabular-nums text-xs font-semibold text-muted-foreground">
                        {index + 1}
                      </TableCell>
                      <TableCell className="font-medium">
                        <Link
                          href={`/dashboard/${orgSlug}/repos/${repo.repoId}/settings/guardrails`}
                          data-testid={`repo-violations-link-${repo.repoId}`}
                          className="flex max-w-[180px] items-center gap-1.5 rounded-sm font-medium text-foreground hover:underline focus-visible:outline-2 focus-visible:outline-ring sm:max-w-[220px]"
                        >
                          <span className="min-w-0 truncate" title={repo.fullName}>{repo.fullName}</span>
                          <ExternalLink className="size-3 shrink-0 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 motion-safe:transition-opacity duration-(--duration-press)" />
                        </Link>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <Badge
                          variant="outline"
                          className={`tabular-nums text-xs ${
                            repo.criticalViolations > 0
                              ? "border-danger bg-surface text-danger font-semibold"
                              : "border-border text-muted-foreground"
                          }`}
                        >
                          {repo.criticalViolations.toLocaleString("en-US")}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                        {repo.totalGuardrailViolations.toLocaleString("en-US")}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                        {repo.totalPrReviews.toLocaleString("en-US")}
                      </TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
