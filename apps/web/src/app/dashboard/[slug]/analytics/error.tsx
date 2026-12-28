"use client";

import { AnalyticsError } from "@/components/analytics/analytics-controls";

/** Shows a recoverable error when the workspace analytics route fails to load. */
export default function AnalyticsRouteError({ retry }: { retry: () => void }) {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight sm:text-display">Analytics</h1>
      <AnalyticsError
        title="Could not load analytics"
        message="Try loading this page again."
        onRetry={retry}
      />
    </>
  );
}
