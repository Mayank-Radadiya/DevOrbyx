import { Skeleton } from "@/components/ui/skeleton";

const ACTIVITY_SKELETON_ROWS = 6;

/** Mirrors the activity list while the route or feed loads. */
export function ActivitySkeleton({ rows = ACTIVITY_SKELETON_ROWS }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading activity">
      <div
        aria-hidden="true"
        className="divide-y divide-hairline rounded-xl border border-hairline bg-panel"
      >
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="grid min-h-28 gap-3 px-4 py-4 sm:grid-cols-[9rem_minmax(0,1fr)] sm:px-6">
            <Skeleton className="h-4 w-24 motion-reduce:animate-none" />
            <div className="flex min-w-0 items-start gap-3">
              <Skeleton className="size-8 shrink-0 rounded-md motion-reduce:animate-none" />
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-4 w-1/2 max-w-48 motion-reduce:animate-none" />
                <Skeleton className="h-4 w-full max-w-md motion-reduce:animate-none" />
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
