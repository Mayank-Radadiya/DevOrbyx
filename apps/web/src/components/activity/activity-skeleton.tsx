import { Skeleton } from "@/components/ui/skeleton";

const ACTIVITY_SKELETON_ROWS = 6;

/** Mirrors a timestamp, event, and evidence row while the activity ledger loads. */
export function ActivitySkeleton({ rows = ACTIVITY_SKELETON_ROWS }: { rows?: number }) {
  return (
    <div>
      <p role="status" className="sr-only">
        Loading activity
      </p>
      <div
        aria-hidden="true"
        className="divide-y divide-hairline rounded-xl border border-hairline bg-panel [&_[data-slot=skeleton]]:animate-none"
      >
        {Array.from({ length: rows }, (_, row) => (
          <div
            key={row}
            className="grid min-w-0 gap-3 px-4 py-4 sm:grid-cols-[9rem_minmax(0,1fr)] sm:px-6"
          >
            <div className="flex h-5 items-center sm:mt-1">
              <Skeleton className="h-3 w-24" />
            </div>
            <div className="flex min-w-0 items-start gap-3">
              <Skeleton className="size-8 shrink-0" />
              <div className="grid min-w-0 flex-1 gap-2">
                <Skeleton className="h-5 w-24 max-w-full" />
                <Skeleton className="h-5 w-40 max-w-full" />
                <Skeleton className="h-5 w-full max-w-md" />
                <Skeleton className="h-(--target) w-28 max-w-full" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
