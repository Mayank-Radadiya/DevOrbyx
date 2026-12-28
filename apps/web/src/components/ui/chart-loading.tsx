import { Skeleton } from "@/components/ui/skeleton";

/** Fills a reserved plot area while its chart bundle loads. */
export function ChartLoading() {
  return (
    <div className="h-full w-full" role="status">
      <span className="sr-only">Loading chart</span>
      <Skeleton className="h-full w-full rounded-lg bg-muted/40 motion-reduce:animate-none" />
    </div>
  );
}
