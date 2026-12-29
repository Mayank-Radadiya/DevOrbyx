"use client";

import { ErrorState } from "@/components/errors/error-state";

/** Offers a retry when this route fails to load. */
export default function SecurityPostureError({ retry }: { retry: () => void }) {
  return (
    <ErrorState
      title="Security posture"
      description="Workspace security posture could not be loaded."
      onRetry={retry}
      returnToDashboard={false}
    />
  );
}
