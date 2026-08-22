import { Skeleton } from "@/components/ui/skeleton";

const ACTIVITY_SKELETON_ROWS = 6;

/**
 * Task 86 — placeholder stack for the Activity Dashboard (Task 82).
 * Each row mimics an Activity Card: icon/avatar circle, title bar,
 * full-width summary bar.
 */
export function ActivitySkeleton({ rows = ACTIVITY_SKELETON_ROWS }: { rows?: number }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading activity">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-start gap-3">
          <Skeleton className="size-10 shrink-0 rounded-full" />
          <div className="flex-1 space-y-2 pt-1">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3 w-full" />
          </div>
        </div>
      ))}
    </div>
  );
}
