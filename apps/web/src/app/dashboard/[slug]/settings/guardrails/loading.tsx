import { Skeleton } from "@/components/ui/skeleton";
import {
  SettingsCountSkeleton,
  WorkspaceSettingsLoading,
} from "@/components/settings/billing-settings-loading";
import { TableSkeleton } from "@/components/settings/table-skeleton";

/** Reserves the settings page structure while workspace data loads. */
export default function Loading() {
  return (
    <WorkspaceSettingsLoading title="Custom AI Guardrails">
      <SettingsCountSkeleton />
      <div className="space-y-3 border-b border-hairline pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Skeleton className="h-6 w-36" />
          <Skeleton className="min-h-(--target) w-28" />
        </div>
        <Skeleton className="min-h-(--target) w-full max-w-sm" />
        <Skeleton className="h-7 w-72 max-w-full" />
      </div>
      <TableSkeleton columns={4} rows={4} announce={false} />
    </WorkspaceSettingsLoading>
  );
}
