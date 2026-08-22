"use client";

import { useEffect } from "react";
import { ErrorState } from "@/components/errors/error-state";

export default function GlobalError({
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
    <html lang="en" className="dark antialiased">
      <body className="min-h-screen bg-background text-foreground">
        <div className="flex min-h-screen items-center justify-center">
          <ErrorState title="DevOrbit ran into a problem" digest={error.digest} onRetry={retry} />
        </div>
      </body>
    </html>
  );
}
