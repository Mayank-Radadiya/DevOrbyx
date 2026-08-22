import { Skeleton } from "@/components/ui/skeleton";
import { ActivitySkeleton } from "@/components/activity/activity-skeleton";

/**
 * Task 86 — instant loading state for the Activity Dashboard (Task 82).
 * Forward-compatible: activates once the activity route segment gains a page.
 */
export default function ActivityLoading() {
  return (
    <div className="min-h-screen bg-background p-4 sm:p-8">
      <div className="mx-auto max-w-5xl space-y-6">
        <div className="space-y-2 border-b border-border/60 pb-5">
          <Skeleton className="h-7 w-48" />
          <Skeleton className="h-4 w-72" />
        </div>
        <ActivitySkeleton />
      </div>
    </div>
  );
}
