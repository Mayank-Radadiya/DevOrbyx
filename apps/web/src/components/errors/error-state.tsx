"use client";

import Link from "next/link";
import { TriangleAlertIcon } from "lucide-react";
import { Button } from "@/components/ui/button";

interface ErrorStateProps {
  title?: string;
  description?: string;
  /** Next.js digest or Sentry event ID for correlating with logs; safe to display. */
  digest?: string;
  eventId?: string;
  onRetry?: () => void;
}

export function ErrorState({
  title = "Something went wrong",
  description = "An unexpected error occurred. You can retry, or return to the dashboard.",
  digest,
  eventId,
  onRetry,
}: ErrorStateProps) {
  const displayId = eventId || digest;

  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-4 text-center">
      <div className="flex size-12 items-center justify-center rounded-full border border-destructive/30 bg-destructive/10">
        <TriangleAlertIcon className="size-6 text-destructive" aria-hidden />
      </div>
      <div className="space-y-1.5">
        <h1 className="text-lg font-semibold text-foreground">{title}</h1>
        <p className="mx-auto max-w-sm text-sm text-muted-foreground">{description}</p>
      </div>
      {displayId ? (
        <p className="font-mono text-xs text-muted-foreground">Error ID: {displayId}</p>
      ) : null}
      <div className="flex items-center gap-3 pt-2">
        {onRetry ? <Button onClick={onRetry}>Try again</Button> : null}
        <Button variant={onRetry ? "outline" : "default"} render={<Link href="/dashboard" />}>
          Return to Dashboard
        </Button>
      </div>
    </div>
  );
}
