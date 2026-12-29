import type { Metadata } from "next";
import Link from "next/link";
import { CheckCircle2, Wrench } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { getMaintenanceMode } from "@/lib/maintenance";
import {
  getServices,
  SERVICE_STATUS_SOURCE_LABEL,
  STATUS_LABELS,
  type ServiceStatus,
} from "@/lib/service-status";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "System Status — DevOrbyx",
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
  const SummaryIcon = maintenanceMode ? Wrench : CheckCircle2;

  // External status provider (BetterStack/Statuspage) if configured; otherwise static text.
  const statusPageUrl = process.env.NEXT_PUBLIC_STATUS_PAGE_URL?.trim();

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-8 sm:px-8 sm:py-16">
      <header className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <div className="space-y-2">
          <h1 className="text-display font-semibold tracking-tight">System Status</h1>
          <p className="text-muted-foreground max-w-prose text-sm">
            Service availability and scheduled maintenance for DevOrbyx.
          </p>
        </div>
        <Badge variant="outline" className="h-auto px-2 py-1 text-xs">
          {SERVICE_STATUS_SOURCE_LABEL}
        </Badge>
      </header>

      <Alert variant={maintenanceMode ? "warning" : "success"} className="[&>svg]:top-5">
        <SummaryIcon className="size-4" aria-hidden />
        <h2 className="text-base font-semibold">
          {maintenanceMode ? "Scheduled maintenance in progress" : "All systems operational"}
        </h2>
        <AlertDescription className="mt-1 text-foreground">
          <p className="max-w-prose">
            {maintenanceMode
              ? "DevOrbyx is temporarily unavailable while we perform maintenance. This page stays reachable — check back shortly."
              : "All core services are marked operational in the manual baseline."}
          </p>
        </AlertDescription>
      </Alert>

      <section aria-labelledby="status-services">
        <Card>
          <CardHeader className="border-b border-border p-4 sm:px-6">
            <h2 id="status-services" className="text-xl font-semibold tracking-tight">
              Services
            </h2>
          </CardHeader>
          <CardContent className="px-4 pb-0 sm:px-6">
            <ul role="list" className="divide-y divide-border">
              {services.map((service) => (
                <li
                  key={service.name}
                  className="flex flex-col items-start gap-2 py-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6"
                >
                  <div className="min-w-0 space-y-1">
                    <p className="font-medium">{service.name}</p>
                    <p className="text-muted-foreground max-w-prose text-sm">
                      {service.description}
                    </p>
                  </div>
                  <Badge
                    variant={STATUS_BADGE_VARIANT[service.status]}
                    className="h-auto gap-1.5 px-2 py-1 text-xs"
                  >
                    <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-current" />
                    {STATUS_LABELS[service.status]}
                  </Badge>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </section>

      <footer className="flex flex-col items-start gap-3 sm:flex-row sm:items-center sm:justify-between sm:gap-6">
        <p className="text-muted-foreground text-sm">
          The DevOrbyx team posts status updates here.
        </p>
        {statusPageUrl ? (
          <Button
            render={<Link href={statusPageUrl} target="_blank" rel="noopener noreferrer" />}
            className="motion-reduce:transition-none"
          >
            Subscribe for updates
          </Button>
        ) : (
          <span className="text-muted-foreground text-sm">
            Subscribe for updates: available via our status provider soon.
          </span>
        )}
      </footer>
    </div>
  );
}
