import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

const layouts = {
  overview: {
    metrics: 3,
    grid: "sm:grid-cols-2 lg:grid-cols-3",
    metricHeight: "h-40",
    charts: ["h-60", "h-60", "h-48"],
  },
  dora: {
    metrics: 4,
    grid: "sm:grid-cols-2 xl:grid-cols-4",
    metricHeight: "h-40",
    charts: ["h-64", "h-64", "h-64"],
  },
  quality: {
    metrics: 5,
    grid: "sm:grid-cols-2 xl:grid-cols-5",
    metricHeight: "h-32",
    charts: ["h-64"],
  },
  roi: {
    metrics: 3,
    grid: "lg:grid-cols-3",
    metricHeight: "h-40",
    charts: ["h-48"],
  },
};

/** Reserves the header, KPI grid and chart areas while analytics data loads. */
export function AnalyticsLoading({
  title,
  section,
}: {
  title: string;
  section: keyof typeof layouts;
}) {
  const { metrics, grid, metricHeight, charts } = layouts[section];
  return (
    <>
      <header className="space-y-4 border-b border-border pb-4">
        <Skeleton className="h-5 w-32 bg-border motion-reduce:animate-none" />
        <h1 className="text-2xl font-semibold tracking-tight sm:text-display">{title}</h1>
        <Skeleton className="h-5 w-full max-w-sm bg-border motion-reduce:animate-none" />
        <Skeleton className="h-9 w-full max-w-64 bg-border motion-reduce:animate-none" />
      </header>
      <p role="status" className="sr-only">
        Loading {title.toLowerCase()}
      </p>
      <div aria-hidden="true" className="space-y-6">
        {section !== "roi" && (
          <Skeleton className="h-14 w-full bg-border motion-reduce:animate-none" />
        )}
        <div className={`grid gap-4 ${grid}`}>
          {Array.from({ length: metrics }, (_, index) => (
            <Card key={index} className={`min-w-0 space-y-3 bg-surface p-5 ${metricHeight}`}>
              <Skeleton className="h-4 w-24 max-w-full bg-border motion-reduce:animate-none" />
              <Skeleton className="h-8 w-16 bg-border motion-reduce:animate-none" />
              <Skeleton className="h-4 w-32 max-w-full bg-border motion-reduce:animate-none" />
            </Card>
          ))}
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          {charts.map((height, index) => (
            <Card
              key={index}
              className={`min-w-0 space-y-4 bg-surface p-4 sm:px-6 ${index === charts.length - 1 ? "lg:col-span-2" : ""}`}
            >
              <Skeleton className="h-10 w-48 max-w-full bg-border motion-reduce:animate-none" />
              <Skeleton className={`w-full bg-border motion-reduce:animate-none ${height}`} />
              <Skeleton className="h-4 w-40 max-w-full bg-border motion-reduce:animate-none" />
            </Card>
          ))}
        </div>
      </div>
    </>
  );
}
