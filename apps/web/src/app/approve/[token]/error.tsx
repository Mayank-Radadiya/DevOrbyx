"use client";

import { ErrorState } from "@/components/errors/error-state";

/** Offers a retry when this route fails to load. */
export default function ApprovalError({ retry }: { retry: () => void }) {
  return (
    <ErrorState
      title="Approve run"
      description="The approval page could not be loaded."
      onRetry={retry}
      returnToDashboard={false}
    />
  );
}
