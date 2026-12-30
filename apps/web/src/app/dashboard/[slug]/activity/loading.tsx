import { ActivitySkeleton } from "@/components/activity/activity-skeleton";
import { PageHeader } from "@/components/redesign/page-header";
import { Skeleton } from "@/components/ui/skeleton";

/** Reserves the activity heading, filters, and ledger before workspace data arrives. */
export default function ActivityLoading() {
  return (
    <div className="mx-auto w-full min-w-0 max-w-6xl space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      <div className="min-w-0 space-y-2">
        <div aria-hidden="true" className="flex h-5 items-center">
          <Skeleton className="h-3 w-32 animate-none" />
        </div>
        <PageHeader
          title="AI activity feed"
          description="Browse pull request reviews and issue triage recorded by the Project Brain."
        />
      </div>
      <div aria-hidden="true" className="grid gap-3 sm:grid-cols-[minmax(0,16rem)_minmax(0,12rem)]">
        <Skeleton className="h-[2.375rem] animate-none" />
        <Skeleton className="h-[2.375rem] animate-none" />
      </div>
      <ActivitySkeleton />
    </div>
  );
}
