import { Skeleton } from "@/components/ui/skeleton";
import {
  SettingsPanelSkeleton,
  WorkspaceSettingsLoading,
} from "@/components/settings/billing-settings-loading";

/** Reserves the settings page structure while workspace data loads. */
export default function Loading() {
  return (
    <WorkspaceSettingsLoading title="Provider keys">
      <Skeleton className="h-12 w-full" />
      {[0, 1].map((provider) => (
        <SettingsPanelSkeleton key={provider}>
          <div className="flex flex-wrap items-center gap-3">
            <Skeleton className="min-h-(--target) w-56 max-w-full" />
            <Skeleton className="min-h-(--target) w-20" />
          </div>
        </SettingsPanelSkeleton>
      ))}
    </WorkspaceSettingsLoading>
  );
}
