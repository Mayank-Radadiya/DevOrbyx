import React from "react";
import { ShieldAlert, AlertTriangle, GitBranch, ShieldCheck } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import type { SecurityOverviewStats } from "@/lib/security";

interface SecurityStatsCardsProps {
  stats: SecurityOverviewStats;
}

export function SecurityStatsCards({ stats }: SecurityStatsCardsProps) {
  const { totalLast30Days, criticalViolations, topNoisyRepos } = stats;

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {/* Card 1: Total Violations (Last 30 Days) */}
      <Card className="border-border/80 shadow-xs" data-testid="stats-card-total">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-muted-foreground text-sm font-medium">
            Total Violations (Last 30 Days)
          </CardTitle>
          <div className="flex size-8 items-center justify-center rounded-md bg-primary/10 text-primary">
            <ShieldCheck className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          <div
            className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl"
            data-testid="stats-total-violations"
          >
            {totalLast30Days}
          </div>
          <p className="text-muted-foreground mt-1 text-xs">
            {totalLast30Days === 0
              ? "All active policies passed without violation"
              : `Detected across PR reviews and automated scans`}
          </p>
        </CardContent>
      </Card>

      {/* Card 2: Critical Violations */}
      <Card className="border-border/80 shadow-xs" data-testid="stats-card-critical">
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-muted-foreground text-sm font-medium">
            Critical Violations
          </CardTitle>
          <div
            className={`flex size-8 items-center justify-center rounded-md ${
              criticalViolations > 0
                ? "bg-destructive/10 text-destructive"
                : "bg-emerald-500/10 text-emerald-500"
            }`}
          >
            {criticalViolations > 0 ? (
              <ShieldAlert className="size-4" />
            ) : (
              <ShieldCheck className="size-4" />
            )}
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex items-center gap-2">
            <span
              className="font-heading text-2xl font-bold tracking-tight text-foreground sm:text-3xl"
              data-testid="stats-critical-violations"
            >
              {criticalViolations}
            </span>
            {criticalViolations > 0 ? (
              <Badge
                variant="destructive"
                className="text-[10px] font-semibold uppercase tracking-wider"
              >
                Action Required
              </Badge>
            ) : (
              <Badge
                variant="secondary"
                className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400"
              >
                Clean
              </Badge>
            )}
          </div>
          <p className="text-muted-foreground mt-1 text-xs">
            {criticalViolations === 0
              ? "No blocking security violations detected"
              : "Strict policies triggering review blockers"}
          </p>
        </CardContent>
      </Card>

      {/* Card 3: Top 3 Noisiest Repositories */}
      <Card
        className="border-border/80 shadow-xs sm:col-span-2 lg:col-span-1"
        data-testid="stats-card-noisiest"
      >
        <CardHeader className="flex flex-row items-center justify-between pb-2">
          <CardTitle className="text-muted-foreground text-sm font-medium">
            Top 3 Noisiest Repositories
          </CardTitle>
          <div className="flex size-8 items-center justify-center rounded-md bg-amber-500/10 text-amber-500">
            <AlertTriangle className="size-4" />
          </div>
        </CardHeader>
        <CardContent>
          <div data-testid="stats-noisiest-repos">
            {topNoisyRepos && topNoisyRepos.length > 0 ? (
              <ul className="space-y-1.5 pt-0.5">
                {topNoisyRepos.map((repo, idx) => (
                  <li
                    key={repo.repoId || repo.repoName || idx}
                    className="flex items-center justify-between text-xs"
                  >
                    <div className="flex items-center gap-1.5 truncate">
                      <GitBranch className="text-muted-foreground size-3.5 shrink-0" />
                      <span className="truncate font-medium text-foreground">{repo.repoName}</span>
                    </div>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {repo.count} {repo.count === 1 ? "violation" : "violations"}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <div className="flex items-center gap-2 pt-1 text-xs text-muted-foreground">
                <span>No repository violations recorded</span>
              </div>
            )}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
