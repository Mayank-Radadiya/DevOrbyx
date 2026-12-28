import { Skeleton } from "@/components/ui/skeleton";

const ACTIVITY_SKELETON_ROWS = 6;

/** Mirrors the activity list while the route or feed loads. */
export function ActivitySkeleton({ rows = ACTIVITY_SKELETON_ROWS }: { rows?: number }) {
  return (
    <div role="status" aria-label="Loading activity">
      <div
        aria-hidden="true"
        className="divide-y divide-border rounded-xl border border-border bg-background"
      >
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="flex min-h-28 items-start gap-3 px-4 py-4 sm:min-h-24">
            <Skeleton className="size-9 shrink-0 rounded-full motion-reduce:animate-none" />
            <div className="min-w-0 flex-1 space-y-2 pt-1">
              <Skeleton className="h-4 w-1/2 max-w-48 motion-reduce:animate-none" />
              <Skeleton className="h-4 w-full max-w-md motion-reduce:animate-none" />
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
