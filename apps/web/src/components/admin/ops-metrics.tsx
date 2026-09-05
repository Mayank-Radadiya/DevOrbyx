import { Activity, AlertTriangle, GitFork, Layers, Percent } from "lucide-react";
import type { OpsOverview, TemporalTelemetryData } from "@/lib/admin/telemetry";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

interface OpsMetricsProps {
  overview: OpsOverview;
  temporal: TemporalTelemetryData;
}

function formatUpdated(d: Date): string {
  return new Date(d).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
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
      value: overview.activeRunsCount.toLocaleString(),
      sub: `${overview.activeRuns.length} most recent shown`,
      icon: Activity,
      iconClass: "bg-blue-500/10 text-blue-500",
    },
    {
      label: "Indexed Active Repos",
      value: overview.totalActiveRepos.toLocaleString(),
      sub: `${overview.repos.length} most recent shown`,
      icon: GitFork,
      iconClass: "bg-violet-500/10 text-violet-500",
    },
    {
      label: "Temporal In-Flight Workflows",
      value: temporal.totalRunningWorkflows.toLocaleString(),
      sub: temporal.isConnected ? `queue latency ${temporal.latencyMs}ms` : "Temporal offline",
      icon: Layers,
      iconClass: "bg-emerald-500/10 text-emerald-500",
    },
    {
      label: "Run Error Rate (24h)",
      value: `${(overview.errorRate24h * 100).toFixed(1)}%`,
      sub: `${overview.failedRuns24h} failed / ${overview.totalRuns24h} total`,
      icon: Percent,
      iconClass: "bg-amber-500/10 text-amber-500",
    },
  ];

  return (
    <div className="space-y-6" data-testid="ops-metrics">
      {overview.status === "unavailable" && (
        <div className="flex items-center gap-3 rounded-lg border border-red-500/30 bg-red-500/10 p-3.5 text-red-400 text-xs">
          <AlertTriangle className="size-4 shrink-0 text-red-500" />
          <div>
            <p className="font-semibold">Ops Data Unavailable</p>
            <p className="text-red-300/80">
              {overview.errorMessage ?? "Database queries timed out. Showing empty state."}
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((s) => (
          <Card
            key={s.label}
            className="border-border/80 bg-card shadow-xs transition-all hover:border-primary/40"
          >
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-xs font-medium text-muted-foreground">{s.label}</CardTitle>
              <div className={`flex size-8 items-center justify-center rounded-md ${s.iconClass}`}>
                <s.icon className="size-4" />
              </div>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-bold tracking-tight text-foreground font-mono">
                {s.value}
              </div>
              <p className="text-[11px] text-muted-foreground mt-1">{s.sub}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card className="border-border/80 bg-card shadow-xs" data-testid="ops-active-runs">
        <CardHeader className="pb-4">
          <CardTitle className="text-base font-semibold text-foreground">
            Active Runs Across All Tenants
          </CardTitle>
          <CardDescription className="text-xs">
            Top {overview.activeRuns.length} most recently updated non-terminal runs. Read-only.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {overview.activeRuns.length === 0 ? (
            <p className="text-xs text-muted-foreground border border-dashed rounded-lg p-8 text-center">
              No active runs right now.
            </p>
          ) : (
            <div className="rounded-lg border border-border/70 overflow-hidden">
              <Table>
                <TableHeader className="bg-muted/40">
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
                        <Badge variant="secondary" className="text-[10px] font-mono">
                          {run.status}
                        </Badge>
                      </TableCell>
                      <TableCell className="font-mono text-xs text-foreground">
                        {run.repoFullName ?? run.repoId}
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {run.orgSlug ?? "—"}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-muted-foreground">
                        {formatUpdated(run.updatedAt)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <Card className="border-border/80 bg-card shadow-xs" data-testid="ops-repos">
        <CardHeader className="pb-4">
          <CardTitle className="text-base font-semibold text-foreground">
            Repositories Across All Tenants
          </CardTitle>
          <CardDescription className="text-xs">
            Top {overview.repos.length} most recently updated repos. Read-only.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {overview.repos.length === 0 ? (
            <p className="text-xs text-muted-foreground border border-dashed rounded-lg p-8 text-center">
              No repositories indexed yet.
            </p>
          ) : (
            <div className="rounded-lg border border-border/70 overflow-hidden">
              <Table>
                <TableHeader className="bg-muted/40">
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
                          variant={repo.ingestionStatus === "error" ? "destructive" : "outline"}
                          className="text-[10px] font-mono"
                        >
                          {repo.ingestionStatus}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-center font-mono text-xs">
                        {repo.isActive ? "yes" : "no"}
                      </TableCell>
                      <TableCell className="text-right font-mono text-xs text-muted-foreground">
                        {formatUpdated(repo.updatedAt)}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
