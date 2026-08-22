"use client";

import { useEffect } from "react";
import { ErrorState } from "@/components/errors/error-state";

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
      title="This workspace hit an error"
      description="Something went wrong loading the dashboard. You can retry, or return to the dashboard."
      digest={error.digest}
      onRetry={retry}
    />
  );
}
