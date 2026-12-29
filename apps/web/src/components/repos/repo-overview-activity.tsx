import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { RunStatusBadge } from "@/components/runs/run-status-badge";
import type { OpenIssueWithTriage, RecentRunSummary } from "./repo-overview-view";

const time = new Intl.DateTimeFormat("en", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});
const row =
  "flex min-h-(--target) min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 px-4 py-2 text-ui hover:bg-surface-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";
const section = "min-w-0 overflow-hidden rounded-xl border border-hairline bg-panel";
const header =
  "flex flex-wrap items-center justify-between gap-x-4 border-b border-hairline px-4 py-2";
const action =
  "inline-flex min-h-(--target) items-center gap-1 rounded-sm text-caption font-medium text-primary hover:underline";

/** Shows open issues and recent runs beside their full repository lists. */
export function RepoOverviewActivity({
  base,
  openIssueCount,
  runCount,
  openIssues,
  recentRuns,
}: {
  base: string;
  openIssueCount: number;
  runCount: number;
  openIssues: OpenIssueWithTriage[];
  recentRuns: RecentRunSummary[];
}) {
  return (
    <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
      <section className={section}>
        <header className={header}>
          <h2 className="text-section font-medium tracking-tight">
            Issues <span className="text-caption text-text-muted">{openIssueCount} open</span>
          </h2>
          <Link className={action} href={`${base}/issues`}>
            All issues <ArrowUpRight aria-hidden="true" className="size-3.5" />
          </Link>
        </header>
        <ul className="divide-y divide-hairline" data-testid="repo-open-issues">
          {openIssues.map((issue) => (
            <li key={issue.id}>
              <Link className={row} href={`${base}/issues/${issue.id}`}>
                <span className="min-w-0 flex-[1_1_12rem] wrap-anywhere">
                  <code className="me-2 text-caption text-text-muted">#{issue.number}</code>
                  {issue.title}
                </span>
                <span className="flex flex-wrap gap-1">
                  {issue.classification && (
                    <Badge variant="secondary" className="capitalize">
                      {issue.classification}
                    </Badge>
                  )}
                  {issue.difficulty && (
                    <Badge variant="secondary" className="capitalize">
                      {issue.difficulty}
                    </Badge>
                  )}
                  {typeof issue.confidence === "number" && (
                    <Badge variant="outline">
                      {Math.round(issue.confidence * 100)}% confidence
                    </Badge>
                  )}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        {!openIssues.length && (
          <p className="px-4 py-5 text-caption text-text-muted">No open issues synced.</p>
        )}
      </section>
      <section className={section}>
        <header className={header}>
          <h2 className="text-section font-medium tracking-tight">
            Recent runs <span className="text-caption text-text-muted">{runCount} total</span>
          </h2>
          <Link className={action} href={`${base}/runs`}>
            Agent Runs <ArrowUpRight aria-hidden="true" className="size-3.5" />
          </Link>
        </header>
        <ul className="divide-y divide-hairline" data-testid="repo-recent-runs">
          {recentRuns.map((run) => (
            <li key={run.id}>
              <Link className={row} href={`${base}/runs/${run.id}`}>
                <code className="text-caption">{run.id.slice(0, 8)}</code>
                <RunStatusBadge status={run.status} />
                <time dateTime={run.createdAt} className="text-caption text-text-muted">
                  {time.format(new Date(run.createdAt))}
                </time>
              </Link>
            </li>
          ))}
        </ul>
        {!recentRuns.length && (
          <p className="px-4 py-5 text-caption text-text-muted">No runs yet.</p>
        )}
      </section>
    </div>
  );
}
