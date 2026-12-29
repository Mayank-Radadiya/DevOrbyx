"use client";

import { ErrorState } from "@/components/errors/error-state";

/** Offers a retry when this route fails to load. */
export default function RepositoriesError({ retry }: { retry: () => void }) {
  return (
    <ErrorState
      title="Repositories"
      description="This repository page could not be loaded."
      onRetry={retry}
      returnToDashboard={false}
    />
  );
}
