"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { ArrowRight, Check, ChevronRight } from "lucide-react";
import { DiffEvidence } from "@/components/redesign/diff-evidence";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatOverviewDate, overviewRunHref, type RecentRun } from "./org-overview-run";

/** Lets readers switch between supplied approvals without shifting the sections below. */
export function OrgOverviewApprovals({
  runs,
  repoNames,
  slug,
}: {
  runs: RecentRun[];
  repoNames: ReadonlyMap<string, string>;
  slug: string;
}) {
  const [selected, setSelected] = useState<string>();
  const name = useId();
  const current = runs.find((run) => run.id === selected) ?? runs[0];

  if (!current) {
    return (
      <p className="px-4 py-4 text-caption text-text-muted">No approvals in the recent runs.</p>
    );
  }

  return (
    <div className="grid lg:grid-cols-[minmax(0,42fr)_minmax(0,58fr)]">
      <fieldset className="grid min-w-0 content-start gap-1 border-b border-hairline p-2 lg:border-e lg:border-b-0">
        <legend className="sr-only">Waiting proposals</legend>
        {runs.map((run) => {
          const title = run.issueTitle || "Run awaiting approval";
          const repoName = repoNames.get(run.repoId);
          return (
            <label key={run.id} className="relative min-w-0">
              <input
                type="radio"
                name={name}
                checked={run.id === current.id}
                onChange={() => setSelected(run.id)}
                className="peer sr-only"
              />
              <span className="grid min-h-14 cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-2 rounded-lg px-3 py-2 text-start hover:bg-surface-hover peer-checked:bg-tint-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-ring lg:min-h-16">
                <span className="min-w-0">
                  <span className="block truncate text-caption font-medium" title={title}>
                    {title}
                  </span>
                  <span className="mt-0.5 flex items-baseline gap-1 text-meta text-text-muted">
                    {repoName && (
                      <>
                        <span className="min-w-0 truncate" title={repoName}>
                          {repoName}
                        </span>
                        <span aria-hidden="true">·</span>
                      </>
                    )}
                    <span className="shrink-0">
                      Created {formatOverviewDate(run.createdAt)} UTC
                    </span>
                  </span>
                </span>
                {run.id === current.id ? (
                  <Check className="size-4 text-primary" aria-hidden="true" />
                ) : (
                  <ChevronRight className="size-4 text-text-muted" aria-hidden="true" />
                )}
              </span>
            </label>
          );
        })}
      </fieldset>
      <div className="grid min-w-0 rounded-b-xl bg-evidence-surface lg:rounded-s-none lg:rounded-e-xl">
        {runs.map((run) => (
          <div
            key={run.id}
            className={cn(
              "col-start-1 row-start-1 grid min-w-0 content-start gap-3 p-3 sm:p-4",
              run.id !== current.id && "invisible"
            )}
            inert={run.id !== current.id}
            role="region"
            aria-label="Selected proposal"
          >
            <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 font-medium wrap-anywhere" title={run.issueTitle || undefined}>
                {run.issueTitle || "Run awaiting approval"}
              </p>
              <Badge variant="warning">Awaiting approval</Badge>
            </div>
            <p className="text-caption wrap-anywhere text-text-muted">
              {run.proposal?.scope ?? "Open the run to inspect the proposed scope before deciding."}
            </p>
            {run.proposal?.diff && <DiffEvidence {...run.proposal.diff} />}
            <div className="flex flex-wrap items-end justify-between gap-3">
              <dl className="flex flex-wrap gap-x-4 gap-y-2 text-meta tabular-nums">
                <div>
                  <dt className="text-text-muted">Created (UTC)</dt>
                  <dd>
                    <time dateTime={run.createdAt}>{formatOverviewDate(run.createdAt)}</time>
                  </dd>
                </div>
                {run.proposal?.reviewer && (
                  <div>
                    <dt className="text-text-muted">Reviewer</dt>
                    <dd className="wrap-anywhere">{run.proposal.reviewer}</dd>
                  </div>
                )}
                {run.proposal?.estimate && (
                  <div>
                    <dt className="text-text-muted">Estimate</dt>
                    <dd>{run.proposal.estimate}</dd>
                  </div>
                )}
              </dl>
              <Button
                size="sm"
                className="min-h-(--target)"
                render={<Link href={overviewRunHref(slug, run)} />}
              >
                Review <ArrowRight aria-hidden="true" />
              </Button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
