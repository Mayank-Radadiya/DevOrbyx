import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

/** Reserves space for overview controls, metrics, and the activity feed. */
export function OverviewSkeleton() {
  return (
    <div role="status" className="space-y-6">
      <span className="sr-only">Loading platform telemetry</span>
      <div aria-hidden="true" className="space-y-6">
        <Skeleton className="h-20 w-full bg-surface motion-reduce:animate-none sm:h-10" />
        <Skeleton className="h-20 w-full bg-surface motion-reduce:animate-none sm:h-14" />
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-32 bg-surface motion-reduce:animate-none" />
          ))}
        </div>
        <Card className="space-y-4 p-4 sm:p-6">
          <Skeleton className="h-5 w-48 bg-background motion-reduce:animate-none" />
          <Skeleton className="h-8 w-full max-w-sm bg-background motion-reduce:animate-none" />
          <Skeleton className="h-32 bg-background motion-reduce:animate-none" />
        </Card>
      </div>
    </div>
  );
}
