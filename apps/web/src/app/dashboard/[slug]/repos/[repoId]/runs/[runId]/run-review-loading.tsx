import { Skeleton } from "@/components/ui/skeleton";

const panel = "min-w-0 rounded-xl border border-hairline bg-panel";
const stages = [0, 1, 2, 3, 4, 5, 6];

/** Preserves the Run Track and context columns after the server authorizes the run. */
export function RunReviewLoading() {
  return (
    <div>
      <p role="status" className="sr-only">
        Loading run details
      </p>
      <div
        aria-hidden="true"
        className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.85fr)_minmax(0,1fr)] [&_[data-slot=skeleton]]:animate-none"
      >
        <div className="grid min-w-0 gap-4">
          <div className={`${panel} space-y-2 p-3 sm:p-4`}>
            <Skeleton className="h-7 w-24" />
            <div className={`${panel} grid gap-2 p-3`}>
              <Skeleton className="h-5 w-40 max-w-full" />
              {stages.map((stage) => (
                <div
                  key={stage}
                  className="grid min-h-(--target) grid-cols-[1.375rem_minmax(0,1fr)_auto] items-center gap-2"
                >
                  <Skeleton className="size-5.5 rounded-full" />
                  <Skeleton className="h-3 w-28 max-w-full" />
                  <Skeleton className="h-4 w-12" />
                </div>
              ))}
            </div>
          </div>
          <div className={`${panel} space-y-3 p-4`}>
            <Skeleton className="h-7 w-32" />
            <Skeleton className="h-12" />
          </div>
        </div>
        <div className="grid min-w-0 gap-3">
          {[0, 1].map((index) => (
            <div key={index} className={`${panel} space-y-3 p-4`}>
              <Skeleton className="h-7 w-24" />
              <div className="space-y-2 rounded-md bg-surface p-2">
                <Skeleton className="h-4 w-28 max-w-full bg-hairline" />
                <Skeleton className="h-4 w-40 max-w-full bg-hairline" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
