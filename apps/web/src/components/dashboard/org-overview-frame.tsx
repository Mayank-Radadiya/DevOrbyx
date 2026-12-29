import type { ReactNode } from "react";
import { Building2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";

/** Shares the overview's heading and spacing with the route fallback. */
export function OrgOverviewFrame({ orgName, children }: { orgName?: string; children: ReactNode }) {
  return (
    <div className="mx-auto grid w-full min-w-0 max-w-6xl gap-6 px-4 py-6 sm:px-6 lg:gap-8 lg:px-8 lg:py-8">
      <header className="flex min-w-0 items-start gap-3 border-b border-border pb-4">
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-border bg-surface text-muted-foreground">
          <Building2 aria-hidden="true" className="size-5" />
        </span>
        <div className="min-w-0">
          {orgName === undefined ? (
            <>
              <h1 className="sr-only">Workspace overview</h1>
              <Skeleton
                aria-hidden="true"
                className="h-8 w-48 max-w-full bg-border motion-reduce:animate-none"
              />
            </>
          ) : (
            <h1
              className="text-2xl leading-8 font-semibold tracking-tight wrap-anywhere text-foreground lg:text-display"
              data-testid="overview-org-name"
            >
              {orgName}
            </h1>
          )}
          <p
            aria-hidden={orgName === undefined ? true : undefined}
            className="text-sm leading-5 text-muted-foreground"
          >
            Workspace overview
          </p>
        </div>
      </header>
      {children}
    </div>
  );
}
