"use client";

import { ErrorState } from "@/components/errors/error-state";

/** Offers a retry when this route fails to load. */
export default function AnalyticsRouteError({ retry }: { retry: () => void }) {
  return (
    <ErrorState
      title="Analytics"
      description="This analytics report could not be loaded."
      onRetry={retry}
      returnToDashboard={false}
      className="px-0 py-0 sm:px-0 lg:px-0"
    />
  );
}
