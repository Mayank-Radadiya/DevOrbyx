import type { ReactNode } from "react";
import Link from "next/link";
import { CheckCircle2, Wrench } from "lucide-react";
import { PublicFooter } from "@/components/marketing/public-footer";
import { PublicHeader } from "@/components/marketing/public-header";
import { PageHeader } from "@/components/redesign/page-header";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { SERVICE_STATUS_SOURCE_LABEL, STATUS_LABELS, type ServiceHealth } from "@/lib/service-status";

const statusBadgeVariant = {
  operational: "success",
  degraded: "warning",
  maintenance: "info",
} as const;

/** Frames the status report and identifies its data source. */
export function StatusView({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-bg text-text">
      <a
        href="#status-content"
        className="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:start-4 focus-visible:top-2 focus-visible:z-60 focus-visible:rounded-lg focus-visible:bg-bg focus-visible:px-4 focus-visible:py-2"
      >
        Skip to main content
      </a>
      <PublicHeader />
      <div
        id="status-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-4xl flex-1 scroll-mt-16 space-y-8 px-4 py-10 sm:px-6 sm:py-14 xl:px-8"
      >
        <PageHeader
          className="border-0 pb-0"
          title="System Status"
          description="Service availability and scheduled maintenance for DevOrbyx."
          action={<Badge variant="outline" className="h-auto px-2 py-1 text-meta">{SERVICE_STATUS_SOURCE_LABEL}</Badge>}
        />
        {children}
      </div>
      <PublicFooter />
    </div>
  );
}

/** Shows the maintenance flag and the named service states from the manual baseline. */
export function StatusDetails({
  maintenanceMode,
  services,
  statusPageUrl,
}: {
  maintenanceMode: boolean;
  services: ServiceHealth[];
  statusPageUrl?: string;
}) {
  const SummaryIcon = maintenanceMode ? Wrench : CheckCircle2;
  return (
    <>
      <Alert
        variant={maintenanceMode ? "warning" : "success"}
        className="border-hairline sm:p-6 sm:[&>svg]:left-6 sm:[&>svg]:top-7 [&>svg]:top-4.5"
      >
        <SummaryIcon className="size-4" aria-hidden="true" />
        <h2 className="text-body font-medium">
          {maintenanceMode ? "Scheduled maintenance in progress" : "All systems operational"}
        </h2>
        <AlertDescription className="mt-1 text-text-muted">
          <p className="max-w-prose">
            {maintenanceMode
              ? "DevOrbyx is temporarily unavailable during scheduled maintenance. Check this page for updates."
              : "All core services are marked operational in the manual baseline."}
          </p>
        </AlertDescription>
      </Alert>

      <StatusServices services={services} />

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-4">
        <p className="text-caption text-text-muted">The DevOrbyx team posts status updates here.</p>
        {statusPageUrl ? (
          <Button
            render={<Link href={statusPageUrl} target="_blank" rel="noopener noreferrer" />}
            className="min-h-(--target) motion-reduce:transition-none"
          >
            Subscribe for updates
          </Button>
        ) : (
          <span className="text-caption text-text-muted">
            Subscribe for updates: available via our status provider soon.
          </span>
        )}
      </div>
    </>
  );
}

/** Groups service descriptions and accessible status labels in a named region. */
export function StatusServices({
  services,
  children,
}: {
  services: ServiceHealth[];
  children?: ReactNode;
}) {
  return (
    <section aria-labelledby="status-services" className="space-y-3">
      <h2 id="status-services" className="text-section font-medium tracking-tight">Services</h2>
      {children ?? (services.length ? (
        <ul role="list" className="divide-y divide-hairline rounded-xl border border-hairline bg-panel">
          {services.map((service) => (
            <li key={service.name} className="flex flex-col items-start gap-2 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-6">
              <div className="min-w-0 space-y-1">
                <p className="text-ui font-medium wrap-anywhere">{service.name}</p>
                <p className="max-w-prose text-caption text-text-muted wrap-anywhere">{service.description}</p>
              </div>
              <Badge
                variant={statusBadgeVariant[service.status]}
                className="h-auto gap-1.5 px-2 py-1 text-meta"
              >
                <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />
                {STATUS_LABELS[service.status]}
              </Badge>
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          heading="h3"
          title="No service entries"
          description="Check back for the next status update."
          className="rounded-xl border border-hairline bg-panel"
        />
      ))}
    </section>
  );
}
