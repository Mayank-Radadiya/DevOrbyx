"use client";

import { ErrorState } from "@/components/errors/error-state";

/** Offers a retry when this route fails to load. */
export default function PersonalSettingsError({ retry }: { retry: () => void }) {
  return (
    <ErrorState
      title="Account settings"
      description="This account settings page could not be loaded."
      onRetry={retry}
      returnToDashboard={false}
    />
  );
}
