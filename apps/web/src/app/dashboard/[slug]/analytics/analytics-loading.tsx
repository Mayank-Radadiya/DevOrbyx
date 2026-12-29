import { PageHeader } from "@/components/redesign/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

const layouts = {
  overview: {
    description:
      "Review AI pull request activity, approvals, and security findings across your repositories.",
    metrics: 3,
    grid: "md:grid-cols-3",
    charts: ["h-60", "h-60", "h-48"],
  },
  dora: {
    description:
      "Track deployments, lead time, change failures, and recovery across production environments.",
    metrics: 4,
    grid: "sm:grid-cols-2 xl:grid-cols-4",
    charts: ["h-64", "h-64", "h-64"],
  },
  quality: {
    description:
      "Track pull request size, review turnaround, and reverts across your repositories.",
    metrics: 5,
    grid: "sm:grid-cols-2 xl:grid-cols-5",
    charts: ["h-64"],
  },
  roi: {
    description:
      "Review successful executions, estimated engineering hours saved, and LLM spend over the last 30 days.",
    metrics: 3,
    grid: "lg:grid-cols-[1fr_1fr_1.3fr]",
    charts: ["h-48"],
  },
};

/** Matches the report navigation, joined metric strip, and chart layout while loading. */
export function AnalyticsLoading({
  title,
  section,
}: {
  title: string;
  section: keyof typeof layouts;
}) {
  const { description, metrics, grid, charts } = layouts[section];

  return (
    <div className="min-w-0 space-y-6 [&_[data-slot=skeleton]]:animate-none">
      <p role="status" className="sr-only">
        Loading {title}
      </p>
      <div className="min-w-0 space-y-4">
        <div className="min-w-0 space-y-2">
          <div aria-hidden="true" className="flex h-5 items-center">
            <Skeleton className="h-3 w-32" />
          </div>
          <PageHeader className="border-b-0 pb-0" title={title} description={description} />
        </div>
        <div
          aria-hidden="true"
          className="flex flex-wrap items-center gap-1 border-b border-hairline"
        >
          {["w-20", "w-28", "w-16"].map((width) => (
            <div key={width} className={cn("flex min-h-(--target) items-center p-3", width)}>
              <Skeleton className="h-3 w-full" />
            </div>
          ))}
        </div>
      </div>
      <div aria-hidden="true" className="space-y-6">
        {section === "roi" ? (
          <Skeleton className="h-7 w-36" />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-4">
            <Skeleton className="h-5 w-36" />
            <Skeleton className="h-[calc(var(--target)+0.5rem)] w-56 max-w-full" />
          </div>
        )}
        <div className="overflow-hidden rounded-xl border border-hairline">
          <div className={cn("grid min-w-0 gap-px bg-hairline", grid)}>
            {Array.from({ length: metrics }, (_, metric) => (
              <div key={metric} className="min-w-0 space-y-2 bg-panel p-4 sm:px-5">
                <Skeleton className="h-5 w-24 max-w-full" />
                <Skeleton className="h-8 w-16 max-w-full" />
                <Skeleton className="h-5 w-32 max-w-full" />
              </div>
            ))}
          </div>
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          {charts.map((height, chart) => (
            <div
              key={chart}
              className={cn(
                "min-w-0 space-y-4 rounded-xl border border-hairline bg-panel p-4 sm:px-6",
                (charts.length === 1 || chart === 2) && "lg:col-span-2"
              )}
            >
              <div className="space-y-2">
                <Skeleton className="h-6 w-48 max-w-full" />
                <Skeleton className="h-4 w-64 max-w-full" />
              </div>
              <Skeleton className={cn("w-full", height)} />
              <Skeleton className="h-4 w-40 max-w-full" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
