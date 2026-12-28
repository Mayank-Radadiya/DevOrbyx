"use client";

import { GitPullRequest, ShieldAlert, Bot, CheckCircle2, AlertTriangle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export interface AnalyticsSummary {
  days: number;
  totalPrReviews: number;
  approvedPrs: number;
  overallAiApprovalRate: number;
  totalGuardrailViolations: number;
  criticalViolations: number;
}

export interface OrgKpisProps {
  summary: AnalyticsSummary;
  isLoading?: boolean;
}

/** Renders the KPI values and reserves space during refresh. */
export function OrgKpis({ summary, isLoading = false }: OrgKpisProps) {
  const approvalRate = summary?.overallAiApprovalRate ?? 0;
  const isHealthyApproval = approvalRate >= 80;
  const hasCriticalViolations = (summary?.criticalViolations ?? 0) > 0;

  return (
    <div
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3"
      data-testid="org-kpis-grid"
    >
      {/* 1. Total Org-Wide PR Reviews */}
      <Card className="min-h-40 min-w-0 bg-surface">
        <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
          <CardTitle className="text-xs font-medium text-muted-foreground">
            Total Org-Wide PR Reviews
          </CardTitle>
          <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-background text-primary">
            <GitPullRequest className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-2">
              <div className="h-8 w-24 motion-safe:animate-pulse rounded bg-border" />
              <div className="h-4 w-32 max-w-full motion-safe:animate-pulse rounded bg-border" />
            </div>
          ) : (
            <>
              <div
                className="text-2xl font-semibold tracking-tight text-foreground tabular-nums"
                data-testid="kpi-total-pr-reviews"
              >
                {summary.totalPrReviews.toLocaleString()}
              </div>
              <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1.5">
                <CheckCircle2 className="size-3.5 text-success shrink-0" />
                <span>
                  <strong className="text-foreground tabular-nums">
                    {summary.approvedPrs.toLocaleString()}
                  </strong>{" "}
                  approved PRs
                </span>
              </p>
            </>
          )}
        </CardContent>
      </Card>

      {/* 2. Overall AI Approval Rate */}
      <Card className="min-h-40 min-w-0 bg-surface">
        <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
          <CardTitle className="text-xs font-medium text-muted-foreground">
            Overall AI Approval Rate
          </CardTitle>
          <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-background text-success">
            <Bot className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-2">
              <div className="h-8 w-24 motion-safe:animate-pulse rounded bg-border" />
              <div className="h-4 w-32 max-w-full motion-safe:animate-pulse rounded bg-border" />
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="text-2xl font-semibold tracking-tight text-foreground tabular-nums"
                  data-testid="kpi-approval-rate"
                >
                  {`${approvalRate.toFixed(1)}%`}
                </span>
                <Badge
                  variant="outline"
                  className={`text-xs ${
                    isHealthyApproval
                      ? "border-success bg-surface text-success"
                      : "border-warning bg-surface text-warning"
                  }`}
                >
                  {isHealthyApproval ? "Optimal" : "Review Needed"}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                Weighted by PR volume across all repos
              </p>
            </>
          )}
        </CardContent>
      </Card>

      {/* 3. Total Guardrail Violations */}
      <Card className="min-h-40 min-w-0 bg-surface">
        <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
          <CardTitle className="text-xs font-medium text-muted-foreground">
            Total Guardrail Violations
          </CardTitle>
          <div className="flex size-8 shrink-0 items-center justify-center rounded-md bg-background text-danger">
            <ShieldAlert className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-2">
              <div className="h-8 w-24 motion-safe:animate-pulse rounded bg-border" />
              <div className="h-4 w-32 max-w-full motion-safe:animate-pulse rounded bg-border" />
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className="text-2xl font-semibold tracking-tight text-foreground tabular-nums"
                  data-testid="kpi-total-violations"
                >
                  {summary.totalGuardrailViolations.toLocaleString()}
                </span>
                {hasCriticalViolations && (
                  <Badge variant="outline" className="border-danger bg-surface text-danger text-xs">
                    {`${summary.criticalViolations} Critical`}
                  </Badge>
                )}
              </div>
              <p className="text-xs text-muted-foreground mt-1 flex items-center gap-1.5">
                {hasCriticalViolations ? (
                  <>
                    <AlertTriangle className="size-3.5 text-danger shrink-0" />
                    <span>Requires security review in top repos</span>
                  </>
                ) : (
                  <span className="text-success">Zero critical security vulnerabilities</span>
                )}
              </p>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
