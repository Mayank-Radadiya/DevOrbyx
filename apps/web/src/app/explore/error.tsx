"use client";

import { ErrorState } from "@/components/errors/error-state";

/** Offers a retry when this route fails to load. */
export default function ExploreError({ retry }: { retry: () => void }) {
  return (
    <ErrorState
      title="Explore"
      description="This Explore page could not be loaded."
      onRetry={retry}
      returnToDashboard={false}
    />
  );
}
