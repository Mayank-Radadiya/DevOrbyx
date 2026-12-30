import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { exploreGridLayout, exploreSearchLayout } from "./explore-view";

const skeletonMotion = "motion-reduce:animate-none";

/** Reserves the search controls and the first rows of the repository grid while they load. */
export function ExploreResultsSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">Loading repositories…</span>
      <div aria-hidden="true" className="space-y-6">
        <div className={exploreSearchLayout}>
          {[0, 1].map((field) => (
            <div key={field} className="space-y-2">
              <Skeleton className={cn("h-5 w-24 bg-bg", skeletonMotion)} />
              <Skeleton className={cn("h-(--target) w-full bg-bg", skeletonMotion)} />
            </div>
          ))}
          <Skeleton className={cn("h-(--target) bg-bg sm:w-20", skeletonMotion)} />
        </div>
        <div className={exploreGridLayout}>
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="min-h-28 space-y-2 bg-bg p-4">
              <Skeleton className={cn("h-5 w-1/2", skeletonMotion)} />
              <Skeleton className={cn("h-4 w-2/3", skeletonMotion)} />
              <Skeleton className={cn("h-4 w-1/3", skeletonMotion)} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Reserves the issue-row layout once the repository is confirmed public. */
export function ExploreIssuesSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">Loading issues…</span>
      <div aria-hidden="true" className="divide-y divide-hairline rounded-xl border border-hairline">
        {[0, 1, 2].map((row) => (
          <div key={row} className="grid min-w-0 gap-3 p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
            <div className="space-y-2">
              <Skeleton className={cn("h-5 w-2/3", skeletonMotion)} />
              <Skeleton className={cn("h-5 w-20", skeletonMotion)} />
            </div>
            <Skeleton className={cn("h-(--target) w-20", skeletonMotion)} />
          </div>
        ))}
      </div>
    </div>
  );
}
