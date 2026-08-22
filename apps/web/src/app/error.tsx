"use client";

import { useEffect } from "react";
import { ErrorState } from "@/components/errors/error-state";

export default function RootError({
  error,
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return <ErrorState digest={error.digest} onRetry={retry} />;
}
