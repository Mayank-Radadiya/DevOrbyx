"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect, useState } from "react";
import { ErrorState } from "@/components/errors/error-state";

export default function RootError({
  error,
  reset,
  retry,
}: {
  error: Error & { digest?: string };
  reset?: () => void;
  retry?: () => void;
}) {
  const [eventId, setEventId] = useState<string | null>(null);

  useEffect(() => {
    try {
      const id = Sentry.captureException(error);
      if (id && typeof id === "string") {
        setEventId(id);
      }
    } catch {
      // Fail safely
    }
  }, [error]);

  const handleRetry = reset || retry;

  return (
    <ErrorState
      title="DevOrbyx ran into a problem"
      eventId={eventId || undefined}
      digest={error.digest}
      onRetry={handleRetry}
    />
  );
}
