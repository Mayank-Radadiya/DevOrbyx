"use client";

import { useTransition } from "react";
import { Users, Building2, GitFork, Bot, RefreshCw, Clock, AlertTriangle } from "lucide-react";
import type { PlatformKpiMetrics } from "@/lib/admin/telemetry";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { refreshKpisAction } from "@/app/admin/overview/actions";

interface KpiCardsProps {
  kpis: PlatformKpiMetrics;
}

export function KpiCards({ kpis }: KpiCardsProps) {
  const [isPending, startTransition] = useTransition();

  const handleRefresh = () => {
    startTransition(async () => {
      await refreshKpisAction();
    });
  };

  const formattedCachedAt = kpis.cachedAt
    ? new Date(kpis.cachedAt).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : "Just now";

  return (
    <div className="space-y-4">
      {/* KPI Controls / Cache Bar */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between text-xs text-muted-foreground bg-card/60 border border-border/70 rounded-lg p-3">
        <div className="flex items-center gap-2">
          <Clock className="size-3.5 text-primary" />
          <span>
            Telemetry Cache TTL: <strong className="font-mono text-foreground">5 min</strong> • Last
            synced: <span className="font-mono text-foreground">{formattedCachedAt}</span>
          </span>
          {kpis.status === "degraded" && (
            <Badge
              variant="outline"
              className="border-amber-500/40 bg-amber-500/10 text-amber-500 text-[10px]"
            >
              Serving Stale Cache
            </Badge>
          )}
          {kpis.status === "unavailable" && (
            <Badge variant="destructive" className="text-[10px]">
              DB Query Timeout (Data Unavailable)
            </Badge>
          )}
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={handleRefresh}
          disabled={isPending}
          className="gap-1.5 text-xs h-7 self-start sm:self-auto"
        >
          <RefreshCw className={`size-3.5 ${isPending ? "animate-spin text-primary" : ""}`} />
          <span>{isPending ? "Refreshing..." : "Force Refresh"}</span>
        </Button>
      </div>

      {kpis.status === "unavailable" && (
        <div className="flex items-center gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-red-400 text-xs">
          <AlertTriangle className="size-4 shrink-0 text-red-500" />
          <div>
            <p className="font-semibold">Aggregate Query Timeout</p>
            <p className="text-red-300/80">
              {kpis.errorMessage ??
                "Database queries took longer than 5000ms. Displaying fallback fallback state."}
            </p>
          </div>
        </div>
      )}

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {/* Total Users */}
        <Card className="border-border/80 bg-card shadow-xs transition-all hover:border-primary/40">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Total Registered Users
            </CardTitle>
            <div className="flex size-8 items-center justify-center rounded-md bg-blue-500/10 text-blue-500">
              <Users className="size-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight text-foreground font-mono">
              {kpis.totalUsers.toLocaleString()}
            </div>
            <p className="text-[11px] text-muted-foreground mt-1 flex items-center gap-1">
              <span className="text-emerald-500 font-medium">All platform</span> accounts
            </p>
          </CardContent>
        </Card>

        {/* Total Organizations */}
        <Card className="border-border/80 bg-card shadow-xs transition-all hover:border-primary/40">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Active Organizations
            </CardTitle>
            <div className="flex size-8 items-center justify-center rounded-md bg-emerald-500/10 text-emerald-500">
              <Building2 className="size-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight text-foreground font-mono">
              {kpis.activeOrgs.toLocaleString()}
            </div>
            <p className="text-[11px] text-muted-foreground mt-1 flex items-center gap-1">
              <span className="text-foreground font-medium">{kpis.totalOrgs}</span> total workspaces
            </p>
          </CardContent>
        </Card>

        {/* Total Synced Repositories */}
        <Card className="border-border/80 bg-card shadow-xs transition-all hover:border-primary/40">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Synced Repositories
            </CardTitle>
            <div className="flex size-8 items-center justify-center rounded-md bg-violet-500/10 text-violet-500">
              <GitFork className="size-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight text-foreground font-mono">
              {kpis.syncedActiveRepos.toLocaleString()}
            </div>
            <p className="text-[11px] text-muted-foreground mt-1 flex items-center gap-1">
              <span className="text-foreground font-medium">{kpis.totalRepos}</span> connected repos
            </p>
          </CardContent>
        </Card>

        {/* Total AI Actions */}
        <Card className="border-border/80 bg-card shadow-xs transition-all hover:border-primary/40">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Total AI Actions Executed
            </CardTitle>
            <div className="flex size-8 items-center justify-center rounded-md bg-primary/10 text-primary">
              <Bot className="size-4" />
            </div>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-bold tracking-tight text-foreground font-mono">
              {kpis.totalAiActions.toLocaleString()}
            </div>
            <div className="text-[11px] text-muted-foreground mt-1 flex items-center justify-between">
              <span>
                PR: <strong className="text-foreground">{kpis.aiActionsBreakdown.prReviews}</strong>
              </span>
              <span>
                Triage:{" "}
                <strong className="text-foreground">{kpis.aiActionsBreakdown.issueTriages}</strong>
              </span>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
