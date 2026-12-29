import { Skeleton } from "@/components/ui/skeleton";
import { ActivitySkeleton } from "@/components/activity/activity-skeleton";

/** Keeps the activity page structure visible while workspace data loads. */
export default function ActivityLoading() {
  return (
    <div className="mx-auto w-full min-w-0 max-w-5xl space-y-6 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
      <header className="space-y-2 border-b border-border pb-6">
        <Skeleton aria-hidden="true" className="h-5 w-32 motion-reduce:animate-none" />
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">AI activity feed</h1>
        <p className="max-w-prose text-sm text-muted-foreground">
          Browse pull request reviews and issue triage recorded by the Project Brain.
        </p>
      </header>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,16rem)_minmax(0,12rem)]">
        <Skeleton aria-hidden="true" className="h-9 motion-reduce:animate-none" />
        <Skeleton aria-hidden="true" className="h-9 motion-reduce:animate-none" />
      </div>
      <ActivitySkeleton />
    </div>
  );
}
