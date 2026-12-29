"use client";

import { ErrorState } from "@/components/errors/error-state";

/** Offers a retry when this route fails to load. */
export default function OnboardingError({ retry }: { retry: () => void }) {
  return (
    <ErrorState
      title="Workspace setup"
      description="The workspace setup page could not be loaded."
      onRetry={retry}
      returnToDashboard={false}
    />
  );
}
