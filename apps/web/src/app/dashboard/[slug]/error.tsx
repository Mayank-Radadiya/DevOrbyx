"use client";

import { ErrorState } from "@/components/errors/error-state";

/** Offers a retry when this route fails to load. */
export default function WorkspaceError({ retry }: { retry: () => void }) {
  return (
    <ErrorState
      title="Workspace unavailable"
      description="This workspace page could not be loaded."
      onRetry={retry}
      returnToDashboard={false}
    />
  );
}
