import { PageHeader } from "@/components/redesign/page-header";
import { Skeleton } from "@/components/ui/skeleton";

/** Reserves the repository header and inventory rows without exposing workspace data. */
export default function RepositoriesLoading() {
  return (
    <div className="mx-auto grid w-full min-w-0 max-w-6xl gap-6 px-4 py-6 md:px-6 xl:px-8 xl:py-8 [&_[data-slot=skeleton]]:animate-none">
      <p role="status" className="sr-only">
        Loading repositories
      </p>
      <div className="space-y-3">
        <div aria-hidden="true" className="flex h-5 items-center gap-2">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-3 w-10" />
        </div>
        <PageHeader title="Repositories" />
      </div>
      <div
        aria-hidden="true"
        className="divide-y divide-hairline rounded-xl border border-hairline bg-panel"
      >
        {Array.from({ length: 5 }, (_, row) => (
          <div key={row} className="flex h-16 items-center justify-between gap-4 px-4">
            <Skeleton className="h-4 w-36 max-w-1/2 rounded-sm" />
            <Skeleton className="h-4 w-16 rounded-full" />
          </div>
        ))}
      </div>
    </div>
  );
}
