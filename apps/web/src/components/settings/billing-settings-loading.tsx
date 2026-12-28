import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { BillingSettingsFrame } from "./billing-settings-frame";

/** Shows route-shaped placeholders and announces that settings are loading. */
export function BillingSettingsLoading({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <BillingSettingsFrame title={title}>
      <p role="status" className="sr-only">
        Loading {title}
      </p>
      <div aria-hidden="true" className="space-y-6">
        {children}
      </div>
    </BillingSettingsFrame>
  );
}

/** Reserves the heading and body of a pending settings panel. */
export function SettingsPanelSkeleton({ className }: { className: string }) {
  return (
    <Card className="space-y-4 p-4 sm:p-6">
      <Skeleton className="h-5 w-36 bg-border motion-reduce:animate-none" />
      <Skeleton className={`bg-border motion-reduce:animate-none ${className}`} />
    </Card>
  );
}
