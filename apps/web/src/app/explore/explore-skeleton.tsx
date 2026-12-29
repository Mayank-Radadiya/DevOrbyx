import { Skeleton } from "@/components/ui/skeleton";

export const repositoryGrid = "grid grid-cols-1 gap-4 md:grid-cols-2";

const skeletonMotion = "motion-reduce:animate-none";

/** Reserves the search controls and the first rows of the repository grid while they load. */
export function ExploreResultsSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">Loading repositories…</span>
      <div aria-hidden="true" className="space-y-6">
        <div className="grid gap-4 rounded-xl border border-border bg-surface p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,15rem)_auto] sm:items-end">
          {[0, 1].map((field) => (
            <div key={field} className="space-y-2">
              <Skeleton className={`h-5 w-24 bg-background ${skeletonMotion}`} />
              <Skeleton className={`h-10 w-full bg-background sm:h-9 ${skeletonMotion}`} />
            </div>
          ))}
          <Skeleton className={`h-10 bg-background sm:h-9 sm:w-20 ${skeletonMotion}`} />
        </div>
        <div className={repositoryGrid}>
          {[0, 1, 2, 3].map((row) => (
            <div key={row} className="min-h-28 space-y-2 rounded-xl border border-border px-4 py-4">
              <Skeleton className={`h-5 w-1/2 ${skeletonMotion}`} />
              <Skeleton className={`h-5 w-2/3 ${skeletonMotion}`} />
              <Skeleton className={`h-4 w-1/3 ${skeletonMotion}`} />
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
      <div aria-hidden="true" className="divide-y divide-border rounded-xl border border-border">
        {[0, 1, 2].map((row) => (
          <div key={row} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
            <div className="flex-1 space-y-2">
              <Skeleton className={`h-5 w-2/3 ${skeletonMotion}`} />
              <Skeleton className={`h-5 w-20 ${skeletonMotion}`} />
            </div>
            <Skeleton className={`h-9 w-20 sm:h-8 ${skeletonMotion}`} />
          </div>
        ))}
      </div>
    </div>
  );
}
