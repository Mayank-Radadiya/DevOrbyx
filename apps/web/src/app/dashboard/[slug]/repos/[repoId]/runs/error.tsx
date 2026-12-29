"use client";

import { ErrorState } from "@/components/errors/error-state";

/** Offers a retry when this route fails to load. */
export default function RunsError({ retry }: { retry: () => void }) {
  return (
    <ErrorState
      title="Runs"
      description="The run history could not be loaded."
      onRetry={retry}
      returnToDashboard={false}
    />
  );
}
