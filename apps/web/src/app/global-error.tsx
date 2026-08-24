"use client";

import * as Sentry from "@sentry/nextjs";
import { useEffect, useState } from "react";
import { TriangleAlertIcon, RefreshCw, LayoutDashboard } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export default function GlobalError({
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
      // Fail safely if Sentry capture fails
    }
  }, [error]);

  const handleRetry = reset || retry;
  const displayId = eventId || error?.digest;

  return (
    <html lang="en" className="dark antialiased">
      <body className="min-h-screen bg-background text-foreground antialiased selection:bg-primary selection:text-primary-foreground">
        <div className="flex min-h-screen items-center justify-center p-4">
          <div className="mx-auto flex w-full max-w-md flex-col items-center justify-center text-center space-y-6">
            <div className="flex size-16 items-center justify-center rounded-2xl border border-destructive/30 bg-destructive/10 text-destructive shadow-sm">
              <TriangleAlertIcon className="size-8" aria-hidden="true" />
            </div>

            <div className="space-y-2">
              <h1 className="text-2xl font-bold tracking-tight text-foreground">
                500 — Internal Server Error
              </h1>
              <p className="text-sm text-muted-foreground leading-relaxed">
                We apologize for the inconvenience. An unexpected server error occurred, and our
                engineering team has been notified.
              </p>
            </div>

            {displayId && (
              <div className="w-full rounded-lg border border-border/60 bg-muted/40 p-3 text-left">
                <div className="text-xs font-medium text-muted-foreground">
                  Error Reference / Support ID:
                </div>
                <div
                  className="mt-1 font-mono text-xs text-foreground select-all break-all"
                  data-testid="sentry-event-id"
                >
                  {displayId}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {handleRetry && (
                <Button onClick={() => handleRetry()} variant="default" className="gap-2">
                  <RefreshCw className="size-4" />
                  Try again
                </Button>
              )}
              <Button variant="outline" className="gap-2" render={<Link href="/dashboard" />}>
                <LayoutDashboard className="size-4" />
                Return to Dashboard
              </Button>
            </div>
          </div>
        </div>
      </body>
    </html>
  );
}
