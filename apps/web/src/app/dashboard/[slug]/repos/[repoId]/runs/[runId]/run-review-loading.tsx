import { Skeleton } from "@/components/ui/skeleton";

/** Matches the status row and review columns while authorized run details load. */
export function RunReviewLoading() {
  return (
    <div role="status" className="space-y-6" aria-label="Loading run details">
      <Skeleton aria-hidden="true" className="h-6 w-48 max-w-full motion-reduce:animate-none" />
      <div aria-hidden="true" className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="space-y-4 rounded-xl border border-border p-4 sm:p-6">
          <Skeleton className="h-5 w-28 motion-reduce:animate-none" />
          <Skeleton className="h-4 w-3/4 motion-reduce:animate-none" />
          <Skeleton className="h-12 motion-reduce:animate-none" />
          <Skeleton className="h-12 motion-reduce:animate-none" />
        </div>
        <div className="space-y-4 rounded-xl border border-border p-4">
          <Skeleton className="h-9 w-60 max-w-full motion-reduce:animate-none" />
          <Skeleton className="h-24 motion-reduce:animate-none" />
        </div>
      </div>
    </div>
  );
}
