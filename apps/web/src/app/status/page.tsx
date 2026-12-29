import type { Metadata } from "next";
import { getMaintenanceMode } from "@/lib/maintenance";
import { getServices } from "@/lib/service-status";
import { StatusDetails, StatusView } from "./status-view";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "System Status — DevOrbyx",
};

/**
 * Public system status page (Task 90). Reachable even while maintenance mode
 * redirects the rest of the app here — see isMaintenanceExemptPath.
 */
export default async function StatusPage() {
  const maintenanceMode = await getMaintenanceMode();
  const services = getServices(maintenanceMode);
  const statusPageUrl = process.env.NEXT_PUBLIC_STATUS_PAGE_URL?.trim();

  return (
    <StatusView>
      <StatusDetails maintenanceMode={maintenanceMode} services={services} statusPageUrl={statusPageUrl} />
    </StatusView>
  );
}
