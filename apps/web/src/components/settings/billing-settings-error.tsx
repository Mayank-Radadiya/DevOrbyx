"use client";

import { ErrorState } from "@/components/errors/error-state";

/** Offers recovery within the workspace when a billing settings route fails. */
export function BillingSettingsError({ title, retry }: { title: string; retry: () => void }) {
  return (
    <ErrorState
      title={title}
      description="These settings could not be loaded."
      onRetry={retry}
      returnToDashboard={false}
    />
  );
}
