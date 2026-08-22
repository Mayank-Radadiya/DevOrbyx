"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, Cpu, Power } from "lucide-react";
import type { TemporalTelemetryData } from "@/lib/admin/telemetry";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { toggleMaintenanceModeAction } from "@/app/admin/overview/actions";

interface SystemHealthTabProps {
  initialMaintenanceMode: boolean;
  initialTemporalTelemetry: TemporalTelemetryData;
}

export function SystemHealthTab({
  initialMaintenanceMode,
  initialTemporalTelemetry,
}: SystemHealthTabProps) {
  const [maintenanceMode, setMaintenanceMode] = useState(initialMaintenanceMode);
  const [isPending, startTransition] = useTransition();
  const [toggleError, setToggleError] = useState<string | null>(null);

  const handleToggleMaintenance = (nextChecked: boolean) => {
    setToggleError(null);
    startTransition(async () => {
      const res = await toggleMaintenanceModeAction(nextChecked);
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
      <Card
        className={`border-2 transition-all shadow-sm ${
          maintenanceMode
            ? "border-amber-500/80 bg-amber-500/5 dark:bg-amber-950/10"
            : "border-border/80 bg-card"
        }`}
      >
        <CardHeader className="pb-3">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div
                className={`flex size-10 items-center justify-center rounded-xl ${
                  maintenanceMode
                    ? "bg-amber-500/20 text-amber-500 ring-2 ring-amber-500/30"
                    : "bg-emerald-500/10 text-emerald-500 ring-1 ring-emerald-500/20"
                }`}
              >
                <Power className="size-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <CardTitle className="text-base font-bold text-foreground">
                    Global Maintenance Mode
                  </CardTitle>
                  <Badge
                    variant={maintenanceMode ? "default" : "secondary"}
                    className={maintenanceMode ? "bg-amber-500 text-black font-semibold" : ""}
                  >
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
            <div className="flex items-center gap-3 self-start sm:self-auto bg-muted/40 p-2 rounded-lg border border-border/60">
              <span className="text-xs font-semibold text-foreground">Quick Toggle:</span>
              <Switch
                checked={maintenanceMode}
                disabled={isPending}
                onCheckedChange={handleToggleMaintenance}
                data-testid="maintenance-mode-switch"
              />
            </div>
          </div>
        </CardHeader>

        {toggleError && (
          <CardContent className="pt-0">
            <p className="text-xs text-red-500 font-medium">{toggleError}</p>
          </CardContent>
        )}
      </Card>

      {/* Temporal Orchestration & Worker Queues */}
      <Card className="border-border/80 bg-card shadow-xs">
        <CardHeader className="pb-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base font-semibold text-foreground flex items-center gap-2">
                <Cpu className="size-4 text-primary" />
                <span>Temporal Workflow Queues & Background Workers</span>
              </CardTitle>
              <CardDescription className="text-xs">
                Real-time queue depth and running workflow metrics across ingestion and AI
                automation workers.
              </CardDescription>
            </div>

            <div className="flex items-center gap-2">
              <Badge
                variant={temporal.isConnected ? "outline" : "destructive"}
                className={`gap-1 text-xs font-mono ${
                  temporal.isConnected
                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-500"
                    : ""
                }`}
              >
                <span
                  className={`size-2 rounded-full ${temporal.isConnected ? "bg-emerald-500 animate-pulse" : "bg-red-500"}`}
                />
                <span>
                  {temporal.isConnected ? "Temporal Cluster Connected" : "Temporal Offline"}
                </span>
              </Badge>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {temporal.errorMessage && (
            <div className="flex items-center gap-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-amber-400 text-xs">
              <AlertTriangle className="size-4 shrink-0" />
              <span>{temporal.errorMessage}</span>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {queues.map((q) => {
              const count = q.data.runningCount;
              const isBacklogged = q.data.status === "backlogged";
              return (
                <div
                  key={q.label}
                  className={`rounded-xl border p-4 transition-all ${
                    isBacklogged
                      ? "border-red-500/60 bg-red-500/5 ring-1 ring-red-500/20"
                      : "border-border/70 bg-card hover:border-primary/40"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-muted-foreground">{q.label}</span>
                    <Badge
                      variant={isBacklogged ? "destructive" : count > 0 ? "default" : "secondary"}
                      className="text-[10px] uppercase font-mono px-1.5 py-0"
                    >
                      {q.data.status}
                    </Badge>
                  </div>

                  <div className="mt-3 flex items-baseline justify-between">
                    <span className="text-2xl font-bold font-mono text-foreground">{count}</span>
                    <span className="text-[11px] text-muted-foreground">In-Flight Tasks</span>
                  </div>

                  <div className="mt-2 text-[10px] text-muted-foreground font-mono truncate border-t border-border/40 pt-2">
                    Type: {q.type}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Infrastructure Health Footer */}
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between pt-2 border-t border-border/50 text-xs text-muted-foreground font-mono">
            <div className="flex items-center gap-4">
              <span>
                Host: <strong className="text-foreground">{temporal.clusterAddress}</strong>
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
