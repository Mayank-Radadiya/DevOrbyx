import { Suspense } from "react";
import type { Metadata } from "next";
import {
  getPlatformKpis,
  getRecentPlatformActivity,
  getTemporalTelemetry,
  getOpsOverview,
  type TemporalTelemetryData,
} from "@/lib/admin/telemetry";
import { getMaintenanceMode } from "@/lib/maintenance";
import { AdminPageHeading } from "@/components/admin/admin-page-heading";
import { AdminOverviewView } from "@/components/admin/admin-overview-view";
import { KpiCards } from "@/components/admin/kpi-cards";
import { RecentActivityFeed } from "@/components/admin/recent-activity-feed";
import { SystemHealthTab } from "@/components/admin/system-health-tab";
import { OrgSearch } from "@/components/admin/org-search";
import { OpsMetrics } from "@/components/admin/ops-metrics";
import { Skeleton } from "@/components/ui/skeleton";

import {
  refreshKpisAction,
  searchOrganizationsAction,
  toggleMaintenanceModeAction,
} from "./actions";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Telemetry & System Health | Super-Admin",
  description: "Global system health, tenant growth, and background worker queues telemetry.",
};

/** Streams the platform panels independently inside the super-admin layout. */
export default function AdminOverviewPage() {
  const temporal = getTemporalTelemetry();

  return (
    <div className="space-y-6">
      <AdminPageHeading
        title="Platform Telemetry & System Health"
        description="Monitor tenant growth, AI usage, background workers, and recent activity across DevOrbyx."
      />
      <AdminOverviewView
        overview={
          <div className="space-y-6">
            <Suspense fallback={<PanelLoading label="platform telemetry" />}>
              <PlatformKpisPanel />
            </Suspense>
            <Suspense fallback={<PanelLoading label="recent platform activity" />}>
              <PlatformActivityPanel />
            </Suspense>
          </div>
        }
        health={
          <Suspense fallback={<PanelLoading label="system health" />}>
            <SystemHealthPanel temporal={temporal} />
          </Suspense>
        }
        tenants={<OrgSearch searchAction={searchOrganizationsAction} />}
        live={
          <Suspense fallback={<PanelLoading label="live operations" />}>
            <LiveOpsPanel temporal={temporal} />
          </Suspense>
        }
      />
    </div>
  );
}

function PanelLoading({ label }: { label: string }) {
  return (
    <div role="status" className="space-y-3 rounded-xl border border-hairline bg-panel p-4 sm:p-6">
      <span className="text-caption text-text-muted">{`Loading ${label}…`}</span>
      <Skeleton aria-hidden="true" className="h-20 bg-surface motion-reduce:animate-none" />
    </div>
  );
}

async function PlatformKpisPanel() {
  return <KpiCards kpis={await getPlatformKpis()} refreshAction={refreshKpisAction} />;
}

async function PlatformActivityPanel() {
  return <RecentActivityFeed initialActivities={await getRecentPlatformActivity(50)} />;
}

async function SystemHealthPanel({ temporal }: { temporal: Promise<TemporalTelemetryData> }) {
  const [initialMaintenanceMode, initialTemporalTelemetry] = await Promise.all([
    getMaintenanceMode(),
    temporal,
  ]);
  return (
    <SystemHealthTab
      toggleMaintenanceAction={toggleMaintenanceModeAction}
      initialMaintenanceMode={initialMaintenanceMode}
      initialTemporalTelemetry={initialTemporalTelemetry}
    />
  );
}

async function LiveOpsPanel({ temporal }: { temporal: Promise<TemporalTelemetryData> }) {
  const [overview, telemetry] = await Promise.all([getOpsOverview(), temporal]);
  return <OpsMetrics overview={overview} temporal={telemetry} />;
}
