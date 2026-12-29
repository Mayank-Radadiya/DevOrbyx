import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import { SpendCapMeter } from "@/components/redesign/spend-cap-meter";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getRunStatusMeta } from "@/lib/runs/status-meta";
import { cn } from "@/lib/utils";
import { OrgOverviewApprovals } from "./org-overview-approvals";
import {
  formatOverviewDate,
  groupOverviewRuns,
  overviewRunHref,
  type RecentRun,
} from "./org-overview-run";

/** Matched spend and cap for a single authorized scope and billing period. */
export interface OverviewBilling {
  spent: number;
  cap: number;
  label: string;
}

const emptyClass = "px-4 py-4 text-caption text-text-muted";
const rowClass =
  "grid min-w-0 items-center gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1.32fr)_minmax(0,1fr)_auto] sm:gap-3";

function OverviewSection({
  id,
  title,
  count,
  children,
}: {
  id: string;
  title: string;
  count?: number;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="min-w-0 scroll-mt-24">
      <div className="mb-2 flex items-center gap-2">
        <h2 id={`${id}-heading`} className="text-body font-medium tracking-tight">
          {title}
        </h2>
        {count !== undefined && (
          <Badge
            variant="secondary"
            size="sm"
            className="tabular-nums"
            aria-label={`${count} in recent runs`}
          >
            {count}
          </Badge>
        )}
      </div>
      <div className="rounded-xl border border-hairline bg-panel">{children}</div>
    </section>
  );
}

/** Arranges the workspace's five triage sections in reading order. */
export function OrgOverviewSections({
  slug,
  runs,
  recentRuns,
  repoNames,
  spend,
  billing,
  costsHref,
  isLoadingSpend,
}: {
  slug: string;
  runs: ReturnType<typeof groupOverviewRuns>;
  recentRuns: RecentRun[];
  repoNames: ReadonlyMap<string, string>;
  spend?: number;
  billing?: OverviewBilling;
  costsHref?: string;
  isLoadingSpend: boolean;
}) {
  return (
    <>
      <OverviewSection id="approvals" title="Approvals waiting" count={runs.waiting.length}>
        <OrgOverviewApprovals runs={runs.waiting} slug={slug} repoNames={repoNames} />
      </OverviewSection>
      <OverviewSection id="running" title="Runs in progress" count={runs.running.length}>
        {runs.running.length ? (
          <ul className="divide-y divide-hairline">
            {runs.running.map((run) => (
              <li key={run.id} className={rowClass}>
                <RunIdentity run={run} repoNames={repoNames} />
                <div className="grid justify-items-start gap-1 text-meta text-text-muted">
                  <Badge variant="info" size="sm">
                    {getRunStatusMeta(run.status).label}
                  </Badge>
                  {run.nextStep && <p className="wrap-anywhere">Next: {run.nextStep}</p>}
                  {(run.elapsed || run.settledSpend) && (
                    <p className="tabular-nums">
                      {[run.elapsed, run.settledSpend].filter(Boolean).join(" · ")}
                    </p>
                  )}
                </div>
                <RunAction slug={slug} run={run}>
                  View run
                </RunAction>
              </li>
            ))}
          </ul>
        ) : (
          <p className={emptyClass}>No work in progress in the recent runs.</p>
        )}
      </OverviewSection>
      <OverviewSection id="spend" title="Spend against cap">
        <div className="grid gap-2 p-4">
          {billing ? (
            <SpendCapMeter {...billing} />
          ) : (
            <>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-caption">
                <span className="text-text-muted">Run spend this month</span>
                {spend !== undefined && (
                  <strong className="font-medium tabular-nums">${spend.toFixed(4)}</strong>
                )}
              </div>
              <p className="text-meta text-text-muted">
                {spend === undefined &&
                  (isLoadingSpend ? "Loading spend. " : "Spend unavailable. ")}
                Cap unavailable
                {costsHref && (
                  <>
                    {" "}
                    ·{" "}
                    <Link className="text-primary underline underline-offset-4" href={costsHref}>
                      View costs
                    </Link>
                  </>
                )}
              </p>
            </>
          )}
        </div>
      </OverviewSection>
      <OverviewSection id="blocked" title="Blocked actions">
        {runs.blocked.length ? (
          <ul className="divide-y divide-hairline">
            {runs.blocked.map((run) => (
              <li key={run.id} className={rowClass}>
                <RunIdentity run={run} repoNames={repoNames} />
                <div className="grid justify-items-start gap-1 text-meta text-text-muted">
                  <Badge variant="error" size="sm">
                    {getRunStatusMeta(run.status).label}
                  </Badge>
                  {run.policyStop && <p className="wrap-anywhere">{run.policyStop}</p>}
                </div>
                <RunAction slug={slug} run={run}>
                  {run.policyStop ? "Evidence" : "Open run"}
                </RunAction>
              </li>
            ))}
          </ul>
        ) : (
          <p className={emptyClass}>No confirmed policy stops in the recent runs.</p>
        )}
      </OverviewSection>
      <OverviewSection id="activity" title="Recent activity">
        {recentRuns.length ? (
          <ol className="divide-y divide-hairline" data-testid="overview-recent-runs">
            {recentRuns.map((run) => {
              const { label, variant } = getRunStatusMeta(run.status);
              return (
                <li key={run.id}>
                  <Link
                    href={overviewRunHref(slug, run)}
                    className={cn(
                      rowClass,
                      "text-caption hover:bg-surface-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                    )}
                  >
                    <time
                      className="text-meta text-text-muted tabular-nums"
                      dateTime={run.createdAt}
                    >
                      {formatOverviewDate(run.createdAt)} UTC
                    </time>
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className="size-1.5 shrink-0 rounded-full bg-text-muted"
                        aria-hidden="true"
                      />
                      <RunIdentity run={run} repoNames={repoNames} />
                    </span>
                    <Badge
                      variant={variant === "destructive" ? "error" : "secondary"}
                      size="sm"
                      className="h-auto w-fit whitespace-normal"
                    >
                      {label}
                    </Badge>
                  </Link>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className={emptyClass}>No recent runs.</p>
        )}
      </OverviewSection>
    </>
  );
}

function RunIdentity({
  run,
  repoNames,
}: {
  run: RecentRun;
  repoNames: ReadonlyMap<string, string>;
}) {
  const repo = repoNames.get(run.repoId);
  return (
    <span className="min-w-0 text-caption font-medium wrap-anywhere">
      {run.issueTitle || "Run"}
      {repo && <span className="block text-meta font-normal text-text-muted">{repo}</span>}
    </span>
  );
}

function RunAction({ slug, run, children }: { slug: string; run: RecentRun; children: ReactNode }) {
  return (
    <Button
      variant="outline"
      size="sm"
      className="min-h-(--target) w-fit"
      render={<Link href={overviewRunHref(slug, run)} />}
    >
      {children} <ArrowRight aria-hidden="true" />
    </Button>
  );
}
