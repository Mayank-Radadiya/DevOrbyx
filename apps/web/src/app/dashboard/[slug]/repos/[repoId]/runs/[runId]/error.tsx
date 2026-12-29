"use client";

import { CircleAlert } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/** Offers a retry when the run review fails to load. */
export default function RunReviewError({ retry }: { retry: () => void }) {
  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-[2rem]">
        Run Review
      </h1>
      <Alert variant="destructive">
        <CircleAlert aria-hidden="true" className="size-4" />
        <AlertDescription>
          <h2 className="text-base font-semibold">Run details could not be loaded</h2>
          <p className="mt-1 text-foreground">Try loading the run again.</p>
        </AlertDescription>
      </Alert>
      <Button variant="outline" onClick={retry}>
        Try again
      </Button>
    </div>
  );
}
