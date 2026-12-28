"use client";

import { useState } from "react";
import { Activity, Cpu, Building2, RadioTower } from "lucide-react";
import type {
  PlatformKpiMetrics,
  PlatformActivityItem,
  TemporalTelemetryData,
  OpsOverview,
} from "@/lib/admin/telemetry";
import { KpiCards } from "./kpi-cards";
import { RecentActivityFeed } from "./recent-activity-feed";
import { SystemHealthTab } from "./system-health-tab";
import { OrgSearch } from "./org-search";
import { OpsMetrics } from "./ops-metrics";

export interface AdminOverviewViewProps {
  kpis: PlatformKpiMetrics;
  recentActivities: PlatformActivityItem[];
  temporalTelemetry: TemporalTelemetryData;
  maintenanceMode: boolean;
  ops: OpsOverview;
}

export function AdminOverviewView({
  kpis,
  recentActivities,
  temporalTelemetry,
  maintenanceMode,
  ops,
}: AdminOverviewViewProps) {
  const [activeTab, setActiveTab] = useState<"overview" | "health" | "tenants" | "live">(
    "overview"
  );

  return (
    <div className="space-y-6">
      {/* Top Banner / Welcome Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between border-b border-border/60 pb-5">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
            <Activity className="size-6 text-primary" />
            <span>Platform Telemetry & System Health</span>
          </h1>
          <p className="text-sm text-muted-foreground mt-1">
            Global operational dashboard for DevOrbyx core engineers: tenant growth, AI compute
            usage, and worker pipelines.
          </p>
        </div>

        {/* Tab Navigation Buttons */}
        <div className="flex items-center gap-1.5 rounded-lg border border-border/80 bg-card p-1 self-start sm:self-auto shadow-xs">
          <button
            type="button"
            onClick={() => setActiveTab("overview")}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              activeTab === "overview"
                ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
            data-testid="tab-overview"
          >
            <Activity className="size-3.5" />
            <span>Overview & KPIs</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("health")}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              activeTab === "health"
                ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
            data-testid="tab-health"
          >
            <Cpu className="size-3.5" />
            <span>System Health & Temporal</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("tenants")}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              activeTab === "tenants"
                ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
            data-testid="tab-tenants"
          >
            <Building2 className="size-3.5" />
            <span>Organization Search</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("live")}
            className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              activeTab === "live"
                ? "bg-primary text-primary-foreground font-semibold shadow-xs"
                : "text-muted-foreground hover:bg-muted hover:text-foreground"
            }`}
            data-testid="tab-live-ops"
          >
            <RadioTower className="size-3.5" />
            <span>Live Ops</span>
          </button>
        </div>
      </div>

      {/* Tab 1: Overview & Metrics */}
      {activeTab === "overview" && (
        <div className="space-y-6">
          <KpiCards kpis={kpis} />
          <RecentActivityFeed initialActivities={recentActivities} />
        </div>
      )}

      {/* Tab 2: System Health & Temporal */}
      {activeTab === "health" && (
        <SystemHealthTab
          initialMaintenanceMode={maintenanceMode}
          initialTemporalTelemetry={temporalTelemetry}
        />
      )}

      {/* Tab 3: Organization Search */}
      {activeTab === "tenants" && <OrgSearch />}

      {/* Tab 4: Live Ops (Task 156 cross-tenant runs/repos grids) */}
      {activeTab === "live" && <OpsMetrics overview={ops} temporal={temporalTelemetry} />}
    </div>
  );
}
