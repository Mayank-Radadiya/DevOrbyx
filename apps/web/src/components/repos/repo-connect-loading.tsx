import { Skeleton } from "@/components/ui/skeleton";

/** Reserves space for the inventory rows while their data loads. */
export function RepoConnectLoading({ message }: { message: string }) {
  return (
    <div>
      <p role="status" className="sr-only">
        {message}
      </p>
      <div aria-hidden="true">
        <div className="border-b border-border bg-surface px-4 py-2 sm:px-6">
          <Skeleton className="h-5 w-24 bg-border motion-reduce:animate-none" />
        </div>
        {[1, 2, 3].map((row) => (
          <div
            key={row}
            className="flex min-h-14 items-center gap-3 border-b border-border px-4 last:border-b-0 sm:px-6"
          >
            <Skeleton className="size-8 shrink-0 bg-border motion-reduce:animate-none" />
            <Skeleton className="h-4 w-40 bg-border motion-reduce:animate-none" />
            <Skeleton className="ms-auto hidden h-4 w-20 shrink-0 bg-border motion-reduce:animate-none @xl:block" />
            <Skeleton className="ms-auto h-6 w-16 shrink-0 bg-border motion-reduce:animate-none" />
          </div>
        ))}
      </div>
    </div>
  );
}
