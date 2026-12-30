import { Skeleton } from "@/components/ui/skeleton";

/** Reserves the telemetry tabs, KPI cards, and recent activity panel. */
export function OverviewSkeleton() {
  return (
    <div>
      <p role="status" className="sr-only">
        Loading platform telemetry
      </p>
      <div aria-hidden="true" className="space-y-6 [&_[data-slot=skeleton]]:animate-none">
        <div className="flex flex-wrap gap-2 rounded-xl border border-hairline bg-surface p-1.5">
          {[0, 1, 2, 3].map((tab) => (
            <Skeleton key={tab} className="min-h-(--target) w-28 max-w-full bg-hairline" />
          ))}
        </div>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-hairline bg-surface p-3">
            <Skeleton className="h-4 w-48 max-w-full bg-hairline" />
            <Skeleton className="min-h-(--target) w-28 bg-hairline" />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[0, 1, 2, 3].map((metric) => (
              <div
                key={metric}
                className="space-y-2 rounded-xl border border-hairline bg-panel p-4"
              >
                <Skeleton className="h-5 w-24 max-w-full" />
                <Skeleton className="h-8 w-14" />
                <Skeleton className="h-4 w-28 max-w-full" />
              </div>
            ))}
          </div>
        </div>
        <div className="space-y-4 rounded-xl border border-hairline bg-panel p-4 sm:p-6">
          <Skeleton className="h-5 w-48 max-w-full" />
          <Skeleton className="h-8 w-full max-w-sm" />
          <div className="divide-y divide-hairline">
            {[0, 1, 2].map((row) => (
              <div key={row} className="flex items-center gap-3 py-3">
                <Skeleton className="size-9 shrink-0 rounded-lg" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-36 max-w-full" />
                  <Skeleton className="h-3 w-48 max-w-full" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
