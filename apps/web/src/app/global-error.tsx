"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import { ErrorState } from "@/components/errors/error-state";
import "./globals.css";

/** Replaces the root document when its layout cannot render. */
export default function GlobalError({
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
    <html lang="en">
      <body
        className="min-h-screen bg-bg text-text antialiased"
        style={{ fontFamily: "system-ui, sans-serif" }}
      >
        <title>DevOrbyx could not load</title>
        <main className="grid min-h-screen items-center">
          <ErrorState
            standalone
            title="DevOrbyx could not load"
            description="Try again or return to the dashboard."
            onRetry={reset ?? retry ?? (() => window.location.reload())}
          />
        </main>
      </body>
    </html>
  );
}
