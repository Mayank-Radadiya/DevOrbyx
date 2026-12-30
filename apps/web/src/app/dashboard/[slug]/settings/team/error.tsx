"use client";

import { ErrorState } from "@/components/errors/error-state";

/** Offers a retry when this route fails to load. */
export default function SettingsRouteError({ retry }: { retry: () => void }) {
  return (
    <ErrorState
      title="Team settings"
      description="Team settings could not be loaded."
      onRetry={retry}
      returnToDashboard={false}
    />
  );
}
