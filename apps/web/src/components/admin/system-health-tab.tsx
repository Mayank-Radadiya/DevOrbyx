"use client";

import { useState, useTransition } from "react";
import { Power } from "lucide-react";
import type { TemporalTelemetryData } from "@/lib/admin/telemetry";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";

interface SystemHealthTabProps {
  initialMaintenanceMode: boolean;
  initialTemporalTelemetry: TemporalTelemetryData;
  toggleMaintenanceAction?: (
    enabled: boolean
  ) => Promise<{ success: boolean; maintenanceMode: boolean; error?: string }>;
}

/** Shows maintenance controls and Temporal worker health. */
export function SystemHealthTab({
  initialMaintenanceMode,
  initialTemporalTelemetry,
  toggleMaintenanceAction,
}: SystemHealthTabProps) {
  const [maintenanceMode, setMaintenanceMode] = useState(initialMaintenanceMode);
  const [isPending, startTransition] = useTransition();
  const [toggleError, setToggleError] = useState<string | null>(null);

  const handleToggleMaintenance = (nextChecked: boolean) => {
    if (!toggleMaintenanceAction) return;
    setToggleError(null);
    startTransition(async () => {
      const res = await toggleMaintenanceAction(nextChecked);
      if (res.success) {
        setMaintenanceMode(res.maintenanceMode);
      } else {
        setToggleError(res.error ?? "Failed to toggle maintenance mode");
      }
    });
  };

  const temporal = initialTemporalTelemetry;
  const queues = [
    {
      label: "Codebase Ingestion Queue",
      type: "RepoIngestionWorkflow & Incremental",
      data: temporal.activeQueues.ingestion,
    },
    {
      label: "AI PR Review Queue",
      type: "PRReviewWorkflow & AIPRReviewWorkflow",
      data: temporal.activeQueues.prReview,
    },
    {
      label: "Issue Triage Queue",
      type: "IssueTriageWorkflow",
      data: temporal.activeQueues.issueTriage,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Maintenance Mode Control Card */}
      <Card variant="outline" className="min-w-0 bg-panel">
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <Power aria-hidden="true" className="size-5 shrink-0 text-muted-foreground" />
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle role="heading" aria-level={2} className="text-base">
                    Global Maintenance Mode
                  </CardTitle>
                  <Badge variant={maintenanceMode ? "warning" : "success"}>
                    {maintenanceMode ? "ACTIVE (SYSTEM RESTRICTED)" : "INACTIVE (OPERATIONAL)"}
                  </Badge>
                </div>
                <CardDescription className="text-xs">
                  {maintenanceMode
                    ? "Customer web traffic is being redirected to /status with 307. Internal team & API routes remain active."
                    : "Platform is serving all standard customer traffic normally."}
                </CardDescription>
              </div>
            </div>

            {/* Quick Toggle Button */}
            <div className="flex shrink-0 items-center gap-3 self-start rounded-lg border border-hairline bg-background p-2 sm:self-auto">
              <span className="text-xs font-semibold text-foreground">Quick Toggle:</span>
              <Switch
                aria-label="Global Maintenance Mode"
                className="motion-reduce:[&_[data-slot=switch-thumb]]:transition-none"
                checked={maintenanceMode}
                disabled={isPending || !toggleMaintenanceAction}
                onCheckedChange={handleToggleMaintenance}
                data-testid="maintenance-mode-switch"
              />
            </div>
          </div>
        </CardHeader>

        {toggleError && (
          <CardContent className="pt-0">
            <Alert variant="destructive">{toggleError}</Alert>
          </CardContent>
        )}
      </Card>

      {/* Temporal Orchestration & Worker Queues */}
      <Card variant="outline" className="min-w-0 bg-panel">
        <CardHeader className="pb-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle role="heading" aria-level={2} className="text-base leading-snug">
                Temporal Workflow Queues & Background Workers
              </CardTitle>
              <CardDescription className="text-xs">
                Real-time queue depth and running workflow metrics across ingestion and AI
                automation workers.
              </CardDescription>
            </div>

            <div className="flex items-center gap-2">
              <Badge variant={temporal.isConnected ? "success" : "error"}>
                {temporal.isConnected ? "Temporal Cluster Connected" : "Temporal Offline"}
              </Badge>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {temporal.errorMessage && <Alert variant="warning">{temporal.errorMessage}</Alert>}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {queues.map((q) => {
              const count = q.data.runningCount;
              const isBacklogged = q.data.status === "backlogged";
              return (
                <div
                  key={q.label}
                  className="min-w-0 rounded-xl border border-hairline bg-background p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-medium text-muted-foreground">{q.label}</span>
                    <Badge variant={isBacklogged ? "error" : count > 0 ? "success" : "secondary"}>
                      {q.data.status}
                    </Badge>
                  </div>

                  <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-2xl font-semibold tabular-nums">{count}</span>
                    <span className="text-xs text-muted-foreground">In-Flight Tasks</span>
                  </div>

                  <div className="mt-2 border-t border-hairline pt-2 font-mono text-xs text-muted-foreground wrap-anywhere">
                    Type: {q.type}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Infrastructure Health Footer */}
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-2 text-xs text-muted-foreground tabular-nums">
            <div className="flex flex-wrap items-center gap-2">
              <span>
                Host:{" "}
                <strong className="font-mono text-foreground wrap-anywhere">
                  {temporal.clusterAddress}
                </strong>
              </span>
              <span>
                Latency: <strong className="text-foreground">{temporal.latencyMs}ms</strong>
              </span>
            </div>
            <div>
              <span>
                Total Active Executions:{" "}
                <strong className="text-foreground">{temporal.totalRunningWorkflows}</strong>
              </span>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
