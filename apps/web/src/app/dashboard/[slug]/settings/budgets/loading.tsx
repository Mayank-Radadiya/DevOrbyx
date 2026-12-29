import { Skeleton } from "@/components/ui/skeleton";
import {
  SettingsPanelSkeleton,
  WorkspaceSettingsLoading,
} from "@/components/settings/billing-settings-loading";

/** Reserves the settings page structure while workspace data loads. */
export default function Loading() {
  return (
    <WorkspaceSettingsLoading title="Budget caps">
      <SettingsPanelSkeleton>
        <div className="grid gap-4 sm:grid-cols-2">
          {[0, 1, 2, 3].map((field) => (
            <div key={field} className="space-y-2">
              <Skeleton className="h-4 w-24 max-w-full" />
              <Skeleton className="min-h-(--target)" />
            </div>
          ))}
        </div>
        <Skeleton className="min-h-(--target) w-28" />
      </SettingsPanelSkeleton>
      <SettingsPanelSkeleton>
        <div className="divide-y divide-hairline">
          {[0, 1, 2].map((cap) => (
            <div key={cap} className="space-y-2 py-3">
              <Skeleton className="h-4 w-28" />
              <Skeleton className="h-2 w-full" />
            </div>
          ))}
        </div>
      </SettingsPanelSkeleton>
    </WorkspaceSettingsLoading>
  );
}
