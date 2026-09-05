import type { Metadata } from "next";
import {
  getPlatformKpis,
  getRecentPlatformActivity,
  getTemporalTelemetry,
  getOpsOverview,
} from "@/lib/admin/telemetry";
import { getMaintenanceMode } from "@/lib/maintenance";
import { AdminOverviewView } from "@/components/admin/admin-overview-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Telemetry & System Health | Super-Admin | DevOrbit",
  description: "Global system health, tenant growth, and background worker queues telemetry.",
};

export default async function AdminOverviewPage() {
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
