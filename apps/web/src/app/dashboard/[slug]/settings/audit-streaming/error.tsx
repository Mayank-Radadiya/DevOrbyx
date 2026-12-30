"use client";

import { ErrorState } from "@/components/errors/error-state";

/** Offers a retry when this route fails to load. */
export default function SettingsRouteError({ retry }: { retry: () => void }) {
  return (
    <ErrorState
      title="Audit streaming"
      description="Audit streaming settings could not be loaded."
      onRetry={retry}
      returnToDashboard={false}
    />
  );
}
