import { Skeleton } from "@/components/ui/skeleton";
import {
  SettingsCountSkeleton,
  SettingsPanelSkeleton,
  WorkspaceSettingsLoading,
} from "./billing-settings-loading";
import { TableSkeleton } from "./table-skeleton";

/** Reserves the route-specific network, policy, or identity settings content. */
export function SecuritySettingsLoading({
  title,
  layout,
}: {
  title: string;
  layout: "allowlist" | "rules" | "scim" | "sso";
}) {
  return (
    <WorkspaceSettingsLoading title={title}>
      {layout === "rules" ? (
        <>
          <SettingsCountSkeleton />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Skeleton className="h-6 w-32" />
            <Skeleton className="min-h-(--target) w-24" />
          </div>
          <TableSkeleton columns={5} announce={false} />
        </>
      ) : layout === "allowlist" ? (
        <SettingsPanelSkeleton>
          <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] xl:items-end">
            {[0, 1].map((field) => (
              <div key={field} className="space-y-1.5">
                <Skeleton className="h-4 w-24 max-w-full" />
                <Skeleton className="min-h-(--target)" />
              </div>
            ))}
            <Skeleton className="min-h-(--target) w-24" />
          </div>
          <div className="divide-y divide-hairline rounded-lg border border-hairline">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex items-center justify-between gap-3 p-3">
                <div className="min-w-0 space-y-1">
                  <Skeleton className="h-4 w-32 max-w-full" />
                  <Skeleton className="h-3 w-24 max-w-full" />
                </div>
                <Skeleton className="size-8 shrink-0" />
              </div>
            ))}
          </div>
        </SettingsPanelSkeleton>
      ) : (
        <>
          <SettingsPanelSkeleton>
            <div className="grid gap-4 lg:grid-cols-2">
              <Skeleton className="h-10" />
              {layout === "sso" && <Skeleton className="h-10" />}
            </div>
          </SettingsPanelSkeleton>
          <SettingsPanelSkeleton>
            <Skeleton className="h-16" />
          </SettingsPanelSkeleton>
          {layout === "sso" && (
            <SettingsPanelSkeleton>
              <div className="grid gap-4 sm:grid-cols-2">
                <Skeleton className="h-14" />
                <Skeleton className="h-14" />
              </div>
              <Skeleton className="h-16" />
            </SettingsPanelSkeleton>
          )}
        </>
      )}
    </WorkspaceSettingsLoading>
  );
}
