import { Activity, GitFork, Layers, Percent } from "lucide-react";
import type { OpsOverview, TemporalTelemetryData } from "@/lib/admin/telemetry";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/empty-state";
import { AdminTable } from "./admin-table";

interface OpsMetricsProps {
  overview: OpsOverview;
  temporal: TemporalTelemetryData;
}

function formatUpdated(d: Date): string {
  return `${new Date(d).toLocaleString("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  })} UTC`;
}

/**
 * Task 156: read-only cross-tenant ops grids + system metrics.
 * Server-rendered with props fetched behind the super-admin layout guard.
 * All lists pre-capped at OPS_PAGE_LIMIT by getOpsOverview.
 */
export function OpsMetrics({ overview, temporal }: OpsMetricsProps) {
  const stats = [
    {
      label: "Active Runs (all tenants)",
      value: overview.activeRunsCount.toLocaleString("en-US"),
      sub: `${overview.activeRuns.length} most recent shown`,
      icon: Activity,
    },
    {
      label: "Indexed Active Repos",
      value: overview.totalActiveRepos.toLocaleString("en-US"),
      sub: `${overview.repos.length} most recent shown`,
      icon: GitFork,
    },
    {
      label: "Temporal In-Flight Workflows",
      value: temporal.totalRunningWorkflows.toLocaleString("en-US"),
      sub: temporal.isConnected ? `queue latency ${temporal.latencyMs}ms` : "Temporal offline",
      icon: Layers,
    },
    {
      label: "Run Error Rate (24h)",
      value: `${(overview.errorRate24h * 100).toFixed(1)}%`,
      sub: `${overview.failedRuns24h} failed / ${overview.totalRuns24h} total`,
      icon: Percent,
    },
  ];

  return (
    <div className="space-y-6" data-testid="ops-metrics">
      {overview.status === "unavailable" && (
        <Alert variant="destructive">
          <AlertDescription>
            Live operations data couldn’t be loaded. Reload this page to try again.
          </AlertDescription>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => (
          <Card key={s.label} variant="outline" className="min-w-0 bg-panel">
            <CardHeader className="flex flex-row items-center justify-between gap-2 p-4 pb-2">
              <CardTitle className="text-xs font-medium text-muted-foreground">{s.label}</CardTitle>
              <s.icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            </CardHeader>
            <CardContent className="p-4 pt-0">
              <div className="text-2xl font-semibold tracking-tight tabular-nums">{s.value}</div>
              <p className="mt-1 text-xs text-muted-foreground tabular-nums">{s.sub}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card variant="outline" className="min-w-0 bg-panel" data-testid="ops-active-runs">
        <CardHeader className="pb-4">
          <CardTitle role="heading" aria-level={2} className="text-base">
            Active Runs Across All Tenants
          </CardTitle>
          <CardDescription className="text-xs">
            Top {overview.activeRuns.length} most recently updated non-terminal runs. Read-only.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {overview.activeRuns.length === 0 ? (
            <EmptyState heading="h3" title="No active runs right now." />
          ) : (
            <AdminTable label="Active runs across all tenants" className="min-w-lg">
              <TableHeader className="bg-background">
                <TableRow>
                  <TableHead className="text-xs font-semibold">Status</TableHead>
                  <TableHead className="text-xs font-semibold">Repository</TableHead>
                  <TableHead className="text-xs font-semibold">Org</TableHead>
                  <TableHead className="text-xs font-semibold text-right">Updated</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {overview.activeRuns.map((run) => (
                  <TableRow key={run.id}>
                    <TableCell>
                      <Badge variant="secondary" className="text-xs">
                        {run.status}
                      </Badge>
                    </TableCell>
                    <TableCell className="font-mono text-xs text-foreground">
                      {run.repoFullName ?? run.repoId}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      <span
                        className="block min-w-0 max-w-40 truncate"
                        title={run.orgSlug ?? undefined}
                      >
                        {run.orgSlug ?? "—"}
                      </span>
                    </TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                      {formatUpdated(run.updatedAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </AdminTable>
          )}
        </CardContent>
      </Card>

      <Card variant="outline" className="min-w-0 bg-panel" data-testid="ops-repos">
        <CardHeader className="pb-4">
          <CardTitle role="heading" aria-level={2} className="text-base">
            Repositories Across All Tenants
          </CardTitle>
          <CardDescription className="text-xs">
            Top {overview.repos.length} most recently updated repos. Read-only.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {overview.repos.length === 0 ? (
            <EmptyState heading="h3" title="No repositories indexed yet." />
          ) : (
            <AdminTable label="Repositories across all tenants" className="min-w-lg">
              <TableHeader className="bg-background">
                <TableRow>
                  <TableHead className="text-xs font-semibold">Repository</TableHead>
                  <TableHead className="text-xs font-semibold">Org</TableHead>
                  <TableHead className="text-xs font-semibold text-center">Ingestion</TableHead>
                  <TableHead className="text-xs font-semibold text-center">Active</TableHead>
                  <TableHead className="text-xs font-semibold text-right">Updated</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {overview.repos.map((repo) => (
                  <TableRow key={repo.id}>
                    <TableCell className="font-mono text-xs text-foreground">
                      {repo.fullName}
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {repo.orgSlug ?? "—"}
                    </TableCell>
                    <TableCell className="text-center">
                      <Badge
                        variant={repo.ingestionStatus === "error" ? "error" : "outline"}
                        className="text-xs"
                      >
                        {repo.ingestionStatus}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-center font-mono text-xs">
                      {repo.isActive ? "yes" : "no"}
                    </TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground tabular-nums">
                      {formatUpdated(repo.updatedAt)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </AdminTable>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
