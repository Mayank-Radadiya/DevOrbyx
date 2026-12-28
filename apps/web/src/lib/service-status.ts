/**
 * System status definitions for the public /status page (Task 90).
 * Kept static/manual for this iteration — no live probes or alerting.
 */

export type ServiceStatus = "operational" | "degraded" | "maintenance";

export const SERVICE_STATUS_SOURCE_LABEL = "Manual baseline";

export const STATUS_LABELS: Record<ServiceStatus, string> = {
  operational: "Operational",
  degraded: "Degraded Performance",
  maintenance: "Under Maintenance",
};

export interface ServiceHealth {
  name: string;
  description: string;
  status: ServiceStatus;
}

/**
 * Core user-facing services. During maintenance mode the AI Chat service is
 * reported as "Under Maintenance"; the rest reflect their manual baseline.
 */
export function getServices(maintenanceMode: boolean): ServiceHealth[] {
  return [
    {
      name: "AI Chat",
      description: "Conversational assistant and project brain queries",
      status: maintenanceMode ? "maintenance" : "operational",
    },
    {
      name: "GitHub Integration",
      description: "App installs, webhooks, PR reviews and issue triage",
      status: "operational",
    },
    {
      name: "Billing",
      description: "Subscriptions, usage metering and invoices",
      status: "operational",
    },
  ];
}
