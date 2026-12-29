"use client";

import { ErrorState } from "@/components/errors/error-state";

/** Offers a retry when this route fails to load. */
export default function RunReviewError({ retry }: { retry: () => void }) {
  return (
    <ErrorState
      title="Run review"
      description="The run details could not be loaded."
      onRetry={retry}
      returnToDashboard={false}
    />
  );
}
