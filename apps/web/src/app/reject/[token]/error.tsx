"use client";

import { ErrorState } from "@/components/errors/error-state";

/** Offers a retry when this route fails to load. */
export default function RejectionError({ retry }: { retry: () => void }) {
  return (
    <ErrorState
      title="Reject run"
      description="The rejection page could not be loaded."
      onRetry={retry}
      returnToDashboard={false}
    />
  );
}
