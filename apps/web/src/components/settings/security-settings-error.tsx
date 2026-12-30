"use client";

import { ErrorState } from "@/components/errors/error-state";

/** Offers recovery without exposing security settings or error details. */
export function SecuritySettingsError({ title, retry }: { title: string; retry: () => void }) {
  return (
    <ErrorState
      title={title}
      description="These settings could not be loaded."
      onRetry={retry}
      returnToDashboard={false}
    />
  );
}
