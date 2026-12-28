import { Suspense } from "react";
import type { Metadata } from "next";
import {
  getPlatformKpis,
  getRecentPlatformActivity,
  getTemporalTelemetry,
  getOpsOverview,
} from "@/lib/admin/telemetry";
import { getMaintenanceMode } from "@/lib/maintenance";
import { AdminOverviewView } from "@/components/admin/admin-overview-view";

import { AdminPageHeading } from "@/components/admin/admin-page-heading";
import { OverviewSkeleton } from "./overview-skeleton";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Telemetry & System Health | Super-Admin | DevOrbyx",
  description: "Global system health, tenant growth, and background worker queues telemetry.",
};

/** Shows platform telemetry inside the super-admin layout. */
export default function AdminOverviewPage() {
  return (
    <div className="space-y-6">
      <AdminPageHeading
        title="Platform Telemetry & System Health"
        description="Monitor tenant growth, AI usage, background workers, and recent activity across DevOrbyx."
      />
      <Suspense fallback={<OverviewSkeleton />}>
        <OverviewData />
      </Suspense>
    </div>
  );
}

async function OverviewData() {
  const [kpis, recentActivities, temporalTelemetry, maintenanceMode, ops] = await Promise.all([
    getPlatformKpis(),
    getRecentPlatformActivity(50),
    getTemporalTelemetry(),
    getMaintenanceMode(),
    getOpsOverview(),
  ]);

  return (
    <AdminOverviewView
      kpis={kpis}
      recentActivities={recentActivities}
      temporalTelemetry={temporalTelemetry}
      maintenanceMode={maintenanceMode}
      ops={ops}
    />
  );
}
