"use client";

import { useState, useTransition } from "react";
import { Users, Building2, GitFork, Bot, RefreshCw, Clock } from "lucide-react";
import type { PlatformKpiMetrics } from "@/lib/admin/telemetry";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

interface KpiCardsProps {
  kpis: PlatformKpiMetrics;
  refreshAction?: () => Promise<{ success: boolean; kpis?: PlatformKpiMetrics }>;
}

/** Shows cached platform metrics and the existing force-refresh action. */
export function KpiCards({ kpis, refreshAction }: KpiCardsProps) {
  const [isPending, startTransition] = useTransition();
  const [refreshResult, setRefreshResult] = useState<"success" | "failure" | null>(null);

  const handleRefresh = () => {
    if (!refreshAction) return;
    setRefreshResult(null);
    startTransition(async () => {
      const result = await refreshAction();
      setRefreshResult(result.success && result.kpis?.status === "healthy" ? "success" : "failure");
    });
  };

  const formattedCachedAt = kpis.cachedAt
    ? `${new Date(kpis.cachedAt).toLocaleTimeString("en-US", {
        timeZone: "UTC",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })} UTC`
    : "Just now";

  const metrics = [
    {
      label: "Total registered users",
      value: kpis.totalUsers,
      detail: "All platform accounts",
      icon: Users,
    },
    {
      label: "Active organizations",
      value: kpis.activeOrgs,
      detail: `${kpis.totalOrgs.toLocaleString("en-US")} total workspaces`,
      icon: Building2,
    },
    {
      label: "Synced repositories",
      value: kpis.syncedActiveRepos,
      detail: `${kpis.totalRepos.toLocaleString("en-US")} connected repos`,
      icon: GitFork,
    },
    {
      label: "Total AI actions executed",
      value: kpis.totalAiActions,
      detail: `${kpis.aiActionsBreakdown.prReviews.toLocaleString("en-US")} PR reviews · ${kpis.aiActionsBreakdown.issueTriages.toLocaleString("en-US")} issue triages`,
      icon: Bot,
    },
  ];

  return (
    <section aria-label="Platform KPIs" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          <Clock aria-hidden="true" className="size-4 shrink-0" />
          <span className="tabular-nums">Cache TTL: 5 min · Last synced: {formattedCachedAt}</span>
          {kpis.status === "degraded" && <Badge variant="warning">Serving stale cache</Badge>}
          {kpis.status === "unavailable" && <Badge variant="error">Data unavailable</Badge>}
          <span role="status" className="text-sm">
            {refreshResult === "success" && "Refreshed"}
          </span>
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={handleRefresh}
          disabled={isPending || !refreshAction}
        >
          <RefreshCw
            aria-hidden="true"
            className={`size-4 ${isPending ? "motion-safe:animate-spin" : ""}`}
          />
          {isPending ? "Refreshing..." : "Force Refresh"}
        </Button>
      </div>

      {(kpis.status === "unavailable" || refreshResult === "failure") && (
        <Alert variant="destructive">
          <AlertDescription>
            Platform metrics couldn’t be loaded. Use Force Refresh to try again.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map(({ label, value, detail, icon: Icon }) => (
          <Card key={label} variant="outline" className="min-w-0 bg-panel">
            <CardHeader className="flex flex-row items-center justify-between gap-2 p-4 pb-2">
              <CardTitle className="text-sm leading-snug text-muted-foreground">{label}</CardTitle>
              <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            </CardHeader>
            <CardContent className="space-y-1 p-4 pt-0">
              <p className="text-2xl font-semibold tracking-tight tabular-nums">
                {value.toLocaleString("en-US")}
              </p>
              <p className="text-xs text-muted-foreground tabular-nums">{detail}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  );
}
