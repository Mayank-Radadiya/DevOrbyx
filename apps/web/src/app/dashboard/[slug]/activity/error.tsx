"use client";

import { ErrorState } from "@/components/errors/error-state";

/** Offers a retry when this route fails to load. */
export default function ActivityError({ retry }: { retry: () => void }) {
  return (
    <ErrorState
      title="AI activity feed"
      description="Workspace activity could not be loaded."
      onRetry={retry}
      returnToDashboard={false}
    />
  );
}
