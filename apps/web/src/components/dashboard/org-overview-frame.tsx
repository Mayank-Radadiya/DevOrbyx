import type { ReactNode } from "react";
import { Skeleton } from "@/components/ui/skeleton";

/** Shares the overview's content width and gutters with the route fallback. */
export function OrgOverviewFrame({ children }: { children: ReactNode }) {
  return (
    <div className="mx-auto grid w-full min-w-0 max-w-6xl gap-6 px-4 py-6 md:px-6 xl:px-8 xl:py-8">
      {children}
    </div>
  );
}

/** Gives the workspace a stable heading with the current run state immediately below it. */
export function OrgOverviewHeading({ orgName, summary }: { orgName?: string; summary?: string }) {
  return (
    <header className="min-w-0 space-y-2">
      <h1
        className="truncate text-caption font-medium text-text-muted"
        data-testid={orgName ? "overview-org-name" : undefined}
        title={orgName}
      >
        {orgName ?? "Workspace overview"}
      </h1>
      {summary ? (
        <p className="max-w-3xl text-title font-medium tracking-display text-text sm:text-display">
          {summary}
        </p>
      ) : (
        <Skeleton
          aria-hidden="true"
          className="h-8 w-104 max-w-full bg-border motion-reduce:animate-none"
        />
      )}
    </header>
  );
}
