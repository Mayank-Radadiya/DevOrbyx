import { Skeleton } from "@/components/ui/skeleton";
import {
  SettingsPanelSkeleton,
  WorkspaceSettingsLoading,
} from "@/components/settings/billing-settings-loading";

/** Reserves the settings page structure while workspace data loads. */
export default function Loading() {
  return (
    <WorkspaceSettingsLoading title="LLM spend">
      <SettingsPanelSkeleton>
        <Skeleton className="h-10 w-32" />
      </SettingsPanelSkeleton>
      <div className="grid gap-4 xl:grid-cols-2">
        {[0, 1].map((series) => (
          <SettingsPanelSkeleton key={series}>
            <Skeleton className="h-56" />
          </SettingsPanelSkeleton>
        ))}
      </div>
      <SettingsPanelSkeleton>
        <Skeleton className="h-16" />
      </SettingsPanelSkeleton>
      <SettingsPanelSkeleton>
        <Skeleton className="h-56" />
      </SettingsPanelSkeleton>
    </WorkspaceSettingsLoading>
  );
}
