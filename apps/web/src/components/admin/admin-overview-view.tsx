"use client";

import { useState } from "react";
import { Activity, Cpu, Building2, RadioTower } from "lucide-react";
import { Button } from "@/components/ui/button";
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

const overviewSections = [
  { id: "overview", label: "Overview & KPIs", icon: Activity, testId: "tab-overview" },
  { id: "health", label: "System Health & Temporal", icon: Cpu, testId: "tab-health" },
  { id: "tenants", label: "Organization Search", icon: Building2, testId: "tab-tenants" },
  { id: "live", label: "Live Ops", icon: RadioTower, testId: "tab-live-ops" },
] as const;

/** Displays the selected telemetry section and keeps the section controls available. */
export function AdminOverviewView({
  kpis,
  recentActivities,
  temporalTelemetry,
  maintenanceMode,
  ops,
}: AdminOverviewViewProps) {
  const [activeTab, setActiveTab] = useState<(typeof overviewSections)[number]["id"]>("overview");

  return (
    <div className="min-w-0 space-y-6">
      <div role="group" aria-label="Telemetry sections" className="flex flex-wrap gap-2">
        {overviewSections.map(({ id, label, icon: Icon, testId }) => (
          <Button
            key={id}
            type="button"
            size="sm"
            variant={activeTab === id ? "default" : "outline"}
            aria-pressed={activeTab === id}
            onClick={() => setActiveTab(id)}
            data-testid={testId}
          >
            <Icon aria-hidden="true" className="size-4" />
            {label}
          </Button>
        ))}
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
