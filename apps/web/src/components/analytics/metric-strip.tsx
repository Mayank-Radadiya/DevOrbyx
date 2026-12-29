import type { ReactNode } from "react";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

interface Metric {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  status?: ReactNode;
  testId?: string;
  valueTestId?: string;
}

/** Aligns related measures in a single surface, with matching refresh placeholders. */
export function MetricStrip({
  metrics,
  columns,
  testId,
  loading = false,
}: {
  metrics: readonly Metric[];
  columns: string;
  testId?: string;
  loading?: boolean;
}) {
  return (
    <Card variant="outline" data-testid={testId}>
      <dl className={cn("grid min-w-0 gap-px overflow-hidden rounded-[inherit] bg-hairline", columns)}>
        {metrics.map(({ label, value, detail, status, testId, valueTestId }) => (
          <div key={label} className="min-w-0 space-y-2 bg-panel p-4 sm:px-5" data-testid={testId}>
            <dt className="text-caption font-medium text-text-muted">{label}</dt>
            <dd className="space-y-1">
              {loading ? (
                <div aria-hidden="true" className="space-y-2 py-1">
                  <Skeleton className="h-7 w-20 motion-reduce:animate-none" />
                  <Skeleton className="h-4 w-32 max-w-full motion-reduce:animate-none" />
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="min-w-0 text-title font-medium tracking-tight text-text tabular-nums wrap-anywhere" data-testid={valueTestId}>
                      {value}
                    </span>
                    {status}
                  </div>
                  {detail && <div className="text-caption text-text-muted tabular-nums">{detail}</div>}
                </>
              )}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  );
}
