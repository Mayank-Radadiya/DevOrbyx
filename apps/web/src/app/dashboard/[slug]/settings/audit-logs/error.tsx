"use client";

import { AuditSettingsRouteError } from "@/components/audit/settings-feedback";

/** Displays recoverable failures in this settings route. */
export default function Error({ retry }: { retry: () => void }) {
  return <AuditSettingsRouteError title="Organization Audit Logs" retry={retry} />;
}
