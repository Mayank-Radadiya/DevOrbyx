import { Skeleton } from "@/components/ui/skeleton";
import { WorkspaceSettingsLoading } from "@/components/settings/billing-settings-loading";

/** Reserves the settings page structure while workspace data loads. */
export default function Loading() {
  return (
    <WorkspaceSettingsLoading title="GitHub App Integration">
      <div className="space-y-3">
        <Skeleton className="h-6 w-36" />
        <Skeleton className="h-4 w-80 max-w-full" />
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-hairline bg-panel p-4">
          <div className="space-y-2">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-4 w-44" />
          </div>
          <Skeleton className="h-9 w-28" />
        </div>
      </div>
      <div className="space-y-3 border-t border-hairline pt-6">
        <Skeleton className="h-6 w-40" />
        <div className="divide-y divide-hairline rounded-xl border border-hairline bg-panel">
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex h-16 items-center justify-between gap-4 px-4">
              <Skeleton className="h-4 w-40 max-w-1/2" />
              <Skeleton className="h-5 w-16 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    </WorkspaceSettingsLoading>
  );
}
