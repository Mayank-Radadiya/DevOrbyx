import type { Metadata } from "next";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Wrench } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getMaintenanceMode } from "@/lib/maintenance";
import { getServices, STATUS_LABELS, type ServiceStatus } from "@/lib/service-status";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "System Status — DevOrbit",
};

const STATUS_BADGE_VARIANT: Record<ServiceStatus, "success" | "warning" | "info"> = {
  operational: "success",
  degraded: "warning",
  maintenance: "info",
};

/**
 * Public system status page (Task 90). Reachable even while maintenance mode
 * redirects the rest of the app here — see isMaintenanceExemptPath.
 */
export default async function StatusPage() {
  const maintenanceMode = await getMaintenanceMode();
  const services = getServices(maintenanceMode);
  const allOperational = services.every((s) => s.status === "operational");

  // External status provider (BetterStack/Statuspage) if configured; otherwise static text.
  const statusPageUrl = process.env.NEXT_PUBLIC_STATUS_PAGE_URL?.trim();

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-2xl flex-col justify-center gap-6 px-4 py-12">
      <div className="space-y-1">
        <h1 className="text-3xl font-semibold tracking-tight">System Status</h1>
        <p className="text-muted-foreground text-sm">
          Current health of DevOrbit services. Updated by our team during incidents and scheduled
          maintenance.
        </p>
      </div>

      {maintenanceMode ? (
        <Alert variant="warning" className="[&>svg]:top-5">
          <Wrench className="size-4" />
          <AlertTitle>Scheduled maintenance in progress</AlertTitle>
          <AlertDescription>
            DevOrbit is temporarily unavailable while we perform maintenance. This page stays
            reachable — check back shortly.
          </AlertDescription>
        </Alert>
      ) : (
        <Alert variant="success" className="[&>svg]:top-5">
          <CheckCircle2 className="size-4" />
          <AlertTitle>All systems operational</AlertTitle>
          <AlertDescription>
            All core services are healthy and responding normally.
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Services</CardTitle>
          <CardDescription>
            {allOperational ? "No reported issues." : "Some services are currently affected."}
          </CardDescription>
        </CardHeader>
        <CardContent className="divide-y">
          {services.map((service) => (
            <div
              key={service.name}
              className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0"
            >
              <div>
                <p className="font-medium">{service.name}</p>
                <p className="text-muted-foreground text-sm">{service.description}</p>
              </div>
              <span className="flex shrink-0 items-center gap-2">
                {service.status !== "operational" && (
                  <AlertCircle className="text-warning size-4" aria-hidden />
                )}
                <Badge variant={STATUS_BADGE_VARIANT[service.status]}>
                  {STATUS_LABELS[service.status]}
                </Badge>
              </span>
            </div>
          ))}
        </CardContent>
      </Card>

      <div className="flex items-center justify-between gap-4">
        <p className="text-muted-foreground text-xs">
          Last reviewed by the DevOrbit team. Status updates are posted here.
        </p>
        {statusPageUrl ? (
          <Button
            render={<Link href={statusPageUrl} target="_blank" rel="noopener noreferrer" />}
            variant="outline"
            size="sm"
          >
            Subscribe for updates
          </Button>
        ) : (
          <span className="text-muted-foreground text-xs">
            Subscribe for updates: available via our status provider soon.
          </span>
        )}
      </div>
    </div>
  );
}
