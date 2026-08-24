"use client";

import Link from "next/link";
import { GitPullRequest, ShieldAlert, Sparkles, Trophy, ExternalLink } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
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

export function OrgLeaderboards({
  orgSlug,
  mostActive = [],
  mostViolations = [],
  isLoading = false,
}: OrgLeaderboardsProps) {
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2" data-testid="org-leaderboards">
      {/* 1. Most Active Repositories */}
      <Card className="border-border/80 bg-card shadow-xs">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Trophy className="size-4" />
              </div>
              <div>
                <CardTitle className="text-base font-semibold">Most Active Repositories</CardTitle>
                <CardDescription className="text-xs">
                  Top codebases by AI pull request review volume
                </CardDescription>
              </div>
            </div>
            <Badge variant="outline" className="font-mono text-xs">
              Top 5
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto" data-testid="leaderboard-most-active">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-12 text-center text-xs">#</TableHead>
                  <TableHead className="text-xs">Repository</TableHead>
                  <TableHead className="text-right text-xs">PR Reviews</TableHead>
                  <TableHead className="text-right text-xs">Approved</TableHead>
                  <TableHead className="text-right text-xs">Approval Rate</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 3 }).map((_, i) => (
                    <TableRow key={`skeleton-active-${i}`}>
                      <TableCell className="text-center font-mono text-xs text-muted-foreground">
                        {i + 1}
                      </TableCell>
                      <TableCell>
                        <div className="h-4 w-28 animate-pulse rounded bg-muted" />
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="ml-auto h-4 w-10 animate-pulse rounded bg-muted" />
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="ml-auto h-4 w-10 animate-pulse rounded bg-muted" />
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="ml-auto h-4 w-12 animate-pulse rounded bg-muted" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : mostActive.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={5}
                      className="py-8 text-center text-sm text-muted-foreground"
                    >
                      <div className="flex flex-col items-center justify-center gap-1.5">
                        <GitPullRequest className="size-6 text-muted-foreground/50" />
                        <p>No repository activity recorded for this period.</p>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  mostActive.map((repo, index) => (
                    <TableRow
                      key={repo.repoId}
                      className="group transition-colors hover:bg-muted/40"
                      data-testid={`row-most-active-${repo.repoId}`}
                    >
                      <TableCell className="text-center font-mono text-xs font-semibold text-muted-foreground">
                        {index + 1}
                      </TableCell>
                      <TableCell className="font-medium">
                        <Link
                          href={`/dashboard/${orgSlug}/repos/${repo.repoId}`}
                          data-testid={`repo-link-${repo.repoId}`}
                          className="flex items-center gap-1.5 text-foreground hover:text-primary transition-colors font-medium truncate max-w-[180px] sm:max-w-[220px]"
                        >
                          <span className="truncate">{repo.fullName}</span>
                          <ExternalLink className="size-3 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                        </Link>
                      </TableCell>
                      <TableCell className="text-right font-mono text-sm font-semibold text-foreground">
                        {repo.totalPrReviews.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-muted-foreground">
                        {repo.approvedPrs.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right">
                        <Badge
                          variant="outline"
                          className={`font-mono text-xs ${
                            repo.aiApprovalRate >= 80
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
                              : repo.aiApprovalRate >= 50
                                ? "border-amber-500/30 bg-amber-500/10 text-amber-500"
                                : "border-red-500/30 bg-red-500/10 text-red-500"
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
      <Card className="border-border/80 bg-card shadow-xs">
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="flex size-8 items-center justify-center rounded-lg bg-red-500/10 text-red-500">
                <ShieldAlert className="size-4" />
              </div>
              <div>
                <CardTitle className="text-base font-semibold">Security Risk Leaderboard</CardTitle>
                <CardDescription className="text-xs">
                  Codebases with the highest critical guardrail violations
                </CardDescription>
              </div>
            </div>
            <Badge variant="outline" className="font-mono text-xs">
              Top 5
            </Badge>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto" data-testid="leaderboard-most-violations">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-12 text-center text-xs">#</TableHead>
                  <TableHead className="text-xs">Repository</TableHead>
                  <TableHead className="text-right text-xs">Critical Violations</TableHead>
                  <TableHead className="text-right text-xs">Total Violations</TableHead>
                  <TableHead className="text-right text-xs">PR Volume</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  Array.from({ length: 3 }).map((_, i) => (
                    <TableRow key={`skeleton-violations-${i}`}>
                      <TableCell className="text-center font-mono text-xs text-muted-foreground">
                        {i + 1}
                      </TableCell>
                      <TableCell>
                        <div className="h-4 w-28 animate-pulse rounded bg-muted" />
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="ml-auto h-4 w-10 animate-pulse rounded bg-muted" />
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="ml-auto h-4 w-10 animate-pulse rounded bg-muted" />
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="ml-auto h-4 w-12 animate-pulse rounded bg-muted" />
                      </TableCell>
                    </TableRow>
                  ))
                ) : mostViolations.length === 0 ? (
                  <TableRow>
                    <TableCell
                      colSpan={5}
                      className="py-8 text-center text-sm text-muted-foreground"
                    >
                      <div className="flex flex-col items-center justify-center gap-1.5">
                        <Sparkles className="size-6 text-emerald-500/50" />
                        <p>No guardrail violations recorded across any repository.</p>
                      </div>
                    </TableCell>
                  </TableRow>
                ) : (
                  mostViolations.map((repo, index) => (
                    <TableRow
                      key={repo.repoId}
                      className="group transition-colors hover:bg-muted/40"
                      data-testid={`row-most-violations-${repo.repoId}`}
                    >
                      <TableCell className="text-center font-mono text-xs font-semibold text-muted-foreground">
                        {index + 1}
                      </TableCell>
                      <TableCell className="font-medium">
                        <Link
                          href={`/dashboard/${orgSlug}/repos/${repo.repoId}/settings/guardrails`}
                          data-testid={`repo-violations-link-${repo.repoId}`}
                          className="flex items-center gap-1.5 text-foreground hover:text-primary transition-colors font-medium truncate max-w-[180px] sm:max-w-[220px]"
                        >
                          <span className="truncate">{repo.fullName}</span>
                          <ExternalLink className="size-3 shrink-0 opacity-0 group-hover:opacity-100 transition-opacity" />
                        </Link>
                      </TableCell>
                      <TableCell className="text-right">
                        <Badge
                          variant="outline"
                          className={`font-mono text-xs ${
                            repo.criticalViolations > 0
                              ? "border-red-500/40 bg-red-500/10 text-red-500 font-bold"
                              : "border-border text-muted-foreground"
                          }`}
                        >
                          {repo.criticalViolations.toLocaleString()}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-muted-foreground">
                        {repo.totalGuardrailViolations.toLocaleString()}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-muted-foreground">
                        {repo.totalPrReviews.toLocaleString()}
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
