import { Skeleton } from "@/components/ui/skeleton";
import {
  SettingsPanelSkeleton,
  WorkspaceSettingsLoading,
} from "@/components/settings/billing-settings-loading";

/** Reserves the settings page structure while workspace data loads. */
export default function Loading() {
  return (
    <WorkspaceSettingsLoading title="Billing & Subscription">
      <SettingsPanelSkeleton className="bg-surface">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <Skeleton className="h-10 w-28 bg-hairline" />
          <Skeleton className="min-h-(--target) w-32 bg-hairline" />
        </div>
      </SettingsPanelSkeleton>
      <div className="space-y-4">
        <div className="space-y-2">
          <Skeleton className="h-6 w-36" />
          <Skeleton className="h-3 w-64 max-w-full" />
        </div>
        <div className="grid gap-4 lg:grid-cols-3">
          {[0, 1, 2].map((plan) => (
            <SettingsPanelSkeleton key={plan}>
              <Skeleton className="h-8 w-24 max-w-full" />
              <Skeleton className="h-28" />
              <Skeleton className="min-h-(--target)" />
            </SettingsPanelSkeleton>
          ))}
        </div>
      </div>
    </WorkspaceSettingsLoading>
  );
}
