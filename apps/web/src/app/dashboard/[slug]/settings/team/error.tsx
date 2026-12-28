"use client";

import { AlertCircle } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/** Offers a retry within the dashboard when team data fails to load. */
export default function TeamSettingsError({ retry }: { retry: () => void }) {
  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-4 px-4 py-6 sm:px-6 sm:py-8">
      <h1 className="text-2xl font-semibold tracking-tight">Team settings</h1>
      <Alert variant="destructive">
        <AlertCircle aria-hidden="true" />
        <AlertDescription>
          <p className="mb-3">Team settings could not be loaded.</p>
          <Button variant="outline" onClick={retry}>
            Retry
          </Button>
        </AlertDescription>
      </Alert>
    </div>
  );
}
