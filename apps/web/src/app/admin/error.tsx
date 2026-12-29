"use client";

import { ErrorState } from "@/components/errors/error-state";

/** Offers a retry when this route fails to load. */
export default function AdminError({ retry }: { retry: () => void }) {
  return (
    <ErrorState
      title="Admin console"
      description="This admin page could not be loaded."
      onRetry={retry}
      returnToDashboard={false}
      className="px-0 py-0 sm:px-0 lg:px-0"
    />
  );
}
