"use client";

import { useEffect } from "react";
import { ErrorState } from "@/components/errors/error-state";

/** Offers recovery when the dashboard cannot render. */
export default function DashboardError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <ErrorState
      title="Dashboard unavailable"
      description="The dashboard could not be loaded. Try again or return to the dashboard."
      onRetry={retry}
      className="min-h-[60vh] content-center"
    />
  );
}
