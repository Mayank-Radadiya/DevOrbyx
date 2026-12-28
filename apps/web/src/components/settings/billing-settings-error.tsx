"use client";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { BillingSettingsFrame } from "./billing-settings-frame";

/** Explains a route load failure and exposes the workspace retry action. */
export function BillingSettingsError({ title, retry }: { title: string; retry: () => void }) {
  return (
    <BillingSettingsFrame title={title}>
      <Alert variant="destructive">
        <h2 className="font-semibold">Could not load this page</h2>
        <AlertDescription>Try loading these settings again.</AlertDescription>
        <Button variant="outline" size="sm" className="mt-3" onClick={retry}>
          Retry
        </Button>
      </Alert>
    </BillingSettingsFrame>
  );
}
