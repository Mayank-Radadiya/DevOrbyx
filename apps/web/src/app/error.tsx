"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import { ErrorState } from "@/components/errors/error-state";

/** Provides app-wide recovery when a page fails to render. */
export default function RootError({
  error,
  reset,
  retry,
}: {
  error: Error & { digest?: string };
  reset?: () => void;
  retry?: () => void;
}) {
  useEffect(() => {
    try {
      Sentry.captureException(error);
    } catch {
      // Recovery remains available if telemetry fails.
    }
  }, [error]);

  return (
    <ErrorState
      title="DevOrbyx ran into a problem"
      onRetry={reset ?? retry}
      className="min-h-[60vh] content-center"
    />
  );
}
