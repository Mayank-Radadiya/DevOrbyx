import { Skeleton } from "@/components/ui/skeleton";
import { WorkspaceSettingsLoading } from "@/components/settings/billing-settings-loading";
import { TableSkeleton } from "@/components/settings/table-skeleton";

/** Reserves the settings page structure while workspace data loads. */
export default function Loading() {
  return (
    <WorkspaceSettingsLoading title="Developer API Keys">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <Skeleton className="h-6 w-32" />
        <Skeleton className="min-h-(--target) w-36" />
      </div>
      <TableSkeleton columns={7} rows={4} announce={false} />
    </WorkspaceSettingsLoading>
  );
}
