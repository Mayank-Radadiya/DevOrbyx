"use client";

import { ErrorState } from "@/components/errors/error-state";

/** Offers a retry when this route fails to load. */
export default function RepositoryError({ retry }: { retry: () => void }) {
  return (
    <ErrorState
      title="Repository"
      description="The repository details could not be loaded."
      onRetry={retry}
      returnToDashboard={false}
    />
  );
}
