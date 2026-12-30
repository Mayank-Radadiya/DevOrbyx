import { Skeleton } from "@/components/ui/skeleton";
import { WorkspaceSettingsLoading } from "@/components/settings/billing-settings-loading";

/** Reserves the settings page structure while workspace data loads. */
export default function Loading() {
  return (
    <WorkspaceSettingsLoading title="Data & Retention">
      <div className="space-y-3">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="h-4 w-96 max-w-full" />
        <div className="grid gap-x-8 gap-y-4 rounded-xl border border-hairline bg-panel p-4 sm:grid-cols-2">
          {[0, 1].map((metric) => (
            <div key={metric} className="space-y-2">
              <Skeleton className="h-4 w-32" />
              <Skeleton className="h-6 w-24" />
            </div>
          ))}
        </div>
      </div>
    </WorkspaceSettingsLoading>
  );
}
