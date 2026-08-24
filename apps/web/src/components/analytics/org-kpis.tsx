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
      <Card className="border-border/80 bg-card shadow-xs transition-all hover:border-primary/40">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-xs font-medium text-muted-foreground">
            Total Org-Wide PR Reviews
          </CardTitle>
          <div className="flex size-8 items-center justify-center rounded-md bg-primary/10 text-primary">
            <GitPullRequest className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-2">
              <div className="h-8 w-24 animate-pulse rounded bg-muted" />
              <div className="h-4 w-32 animate-pulse rounded bg-muted" />
            </div>
          ) : (
            <>
              <div
                className="text-2xl font-bold tracking-tight text-foreground font-mono"
                data-testid="kpi-total-pr-reviews"
              >
                {summary.totalPrReviews.toLocaleString()}
              </div>
              <p className="text-[11px] text-muted-foreground mt-1 flex items-center gap-1.5">
                <CheckCircle2 className="size-3.5 text-emerald-500 shrink-0" />
                <span>
                  <strong className="text-foreground font-mono">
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
      <Card className="border-border/80 bg-card shadow-xs transition-all hover:border-primary/40">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-xs font-medium text-muted-foreground">
            Overall AI Approval Rate
          </CardTitle>
          <div className="flex size-8 items-center justify-center rounded-md bg-emerald-500/10 text-emerald-500">
            <Bot className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-2">
              <div className="h-8 w-24 animate-pulse rounded bg-muted" />
              <div className="h-4 w-32 animate-pulse rounded bg-muted" />
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <span
                  className="text-2xl font-bold tracking-tight text-foreground font-mono"
                  data-testid="kpi-approval-rate"
                >
                  {`${approvalRate.toFixed(1)}%`}
                </span>
                <Badge
                  variant="outline"
                  className={`text-[10px] ${
                    isHealthyApproval
                      ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-500"
                      : "border-amber-500/30 bg-amber-500/10 text-amber-500"
                  }`}
                >
                  {isHealthyApproval ? "Optimal" : "Review Needed"}
                </Badge>
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">
                Weighted by PR volume across all repos
              </p>
            </>
          )}
        </CardContent>
      </Card>

      {/* 3. Total Guardrail Violations */}
      <Card className="border-border/80 bg-card shadow-xs transition-all hover:border-primary/40">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-xs font-medium text-muted-foreground">
            Total Guardrail Violations
          </CardTitle>
          <div className="flex size-8 items-center justify-center rounded-md bg-red-500/10 text-red-500">
            <ShieldAlert className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          {isLoading ? (
            <div className="space-y-2">
              <div className="h-8 w-24 animate-pulse rounded bg-muted" />
              <div className="h-4 w-32 animate-pulse rounded bg-muted" />
            </div>
          ) : (
            <>
              <div className="flex items-center gap-2">
                <span
                  className="text-2xl font-bold tracking-tight text-foreground font-mono"
                  data-testid="kpi-total-violations"
                >
                  {summary.totalGuardrailViolations.toLocaleString()}
                </span>
                {hasCriticalViolations && (
                  <Badge
                    variant="outline"
                    className="border-red-500/30 bg-red-500/10 text-red-500 text-[10px]"
                  >
                    {`${summary.criticalViolations} Critical`}
                  </Badge>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground mt-1 flex items-center gap-1.5">
                {hasCriticalViolations ? (
                  <>
                    <AlertTriangle className="size-3.5 text-red-500 shrink-0" />
                    <span>Requires security review in top repos</span>
                  </>
                ) : (
                  <span className="text-emerald-500">Zero critical security vulnerabilities</span>
                )}
              </p>
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
