import type { ReactNode } from "react";
import { PageHeader } from "@/components/redesign/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

/** Reserves the workspace settings frame without rendering role-based navigation. */
export function WorkspaceSettingsLoading({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl space-y-4 px-4 py-6 text-text sm:px-6 lg:px-8 [&_[data-slot=skeleton]]:animate-none">
      <p role="status" className="sr-only">
        Loading {title}
      </p>
      <div aria-hidden="true" className="flex h-5 items-center gap-2">
        <Skeleton className="h-3 w-20" />
        <Skeleton className="h-3 w-14" />
        <Skeleton className="h-3 w-20" />
      </div>
      <div className="grid min-w-0 gap-4 md:grid-cols-[11rem_minmax(0,1fr)] md:gap-6 xl:grid-cols-[13rem_minmax(0,1fr)]">
        <div aria-hidden="true" className="min-w-0 md:border-e md:border-hairline md:pe-3">
          <div className="grid gap-1 md:hidden">
            <div className="flex h-5 items-center">
              <Skeleton className="h-3 w-32" />
            </div>
            <Skeleton className="min-h-(--target) w-full" />
          </div>
          <div className="hidden space-y-4 md:block">
            {[0, 1, 2, 3, 4].map((group) => (
              <div key={group}>
                <div className="flex h-5 items-center px-2">
                  <Skeleton className="h-3 w-14" />
                </div>
                {[0, 1, 2].map((index) => (
                  <div key={index} className="flex min-h-(--target) items-center px-2">
                    <Skeleton className="h-3 w-24" />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
        <div className="min-w-0 space-y-6">
          <PageHeader
            title={title}
            description={
              <span aria-hidden="true" className="flex h-5 w-full items-center">
                <span className="block h-3 w-96 max-w-full rounded-md bg-surface" />
              </span>
            }
          />
          <div aria-hidden="true" className="space-y-6">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Holds the heading and content footprint of one outlined settings panel. */
export function SettingsPanelSkeleton({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "min-w-0 space-y-4 rounded-xl border border-hairline bg-panel p-4 sm:p-6",
        className
      )}
    >
      <div className="space-y-2">
        <Skeleton className="h-5 w-40 max-w-full" />
        <Skeleton className="h-3 w-64 max-w-full" />
      </div>
      {children}
    </div>
  );
}

/** Mirrors the three-column count strip on policy pages. */
export function SettingsCountSkeleton() {
  return (
    <div className="grid grid-cols-3 divide-x divide-hairline rounded-xl border border-hairline bg-panel">
      {[0, 1, 2].map((cell) => (
        <div key={cell} className="grid min-w-0 content-start gap-2 p-3 sm:p-4">
          <Skeleton className="h-3 w-16 max-w-full" />
          <Skeleton className="h-6 w-8 max-w-full" />
        </div>
      ))}
    </div>
  );
}
