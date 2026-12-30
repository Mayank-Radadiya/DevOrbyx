"use client";

import { ErrorState } from "@/components/errors/error-state";

/** Offers a retry when this route fails to load. */
export default function TrackingError({ retry }: { retry: () => void }) {
  return (
    <ErrorState
      title="Track your run"
      description="Run tracking could not be loaded."
      onRetry={retry}
      returnToDashboard={false}
    />
  );
}
