import { ArrowUpRight } from "lucide-react";
import { publicFocus } from "@/components/marketing/public-footer";
import { RunStatusBadge } from "@/components/runs/run-status-badge";
import { EmptyState } from "@/components/ui/empty-state";
import type { ProfileActivityItem } from "@/lib/users/stats";
import { cn } from "@/lib/utils";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Lists recent runs and pull requests, with unavailable repository details redacted. */
export function RecentActivityList({ activities }: { activities: ProfileActivityItem[] }) {
  return (
    <section aria-labelledby="recent-activity-heading" className="space-y-3" data-testid="recent-activity">
      <h2 id="recent-activity-heading" className="text-section font-medium tracking-tight">Recent activity</h2>
      {activities.length === 0 ? (
        <EmptyState
          data-testid="recent-activity-empty"
          heading="h3"
          className="rounded-xl border border-hairline bg-panel"
          title="This user hasn’t made any AI-assisted contributions yet."
        />
      ) : (
        <ul role="list" className="divide-y divide-hairline border-y border-hairline">
          {activities.map((item) => (
            <li
              key={item.id}
              data-testid="recent-activity-item"
              className="grid min-w-0 gap-2 py-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-4"
            >
              <div className="min-w-0 space-y-1">
                <p className="text-ui font-medium wrap-anywhere">
                  {item.issueTitle ?? `Run ${item.id.slice(0, 8)}`}
                </p>
                <p className="font-mono text-caption text-text-muted wrap-anywhere" translate="no">
                  {item.repoFullName ?? "private repository"}
                </p>
              </div>
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 sm:max-w-72 sm:justify-end">
                <RunStatusBadge status={item.status} />
                {item.prUrl ? (
                  <a
                    href={item.prUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn("inline-flex min-h-(--target) scroll-mt-16 items-center gap-1 rounded-md text-caption font-medium text-primary tabular-nums hover:underline", publicFocus)}
                  >
                    <span>{item.prNumber != null ? `PR #${item.prNumber}` : "PR"}</span>
                    <ArrowUpRight className="size-4" aria-hidden="true" />
                  </a>
                ) : null}
                <time dateTime={item.createdAt} className="text-meta text-text-muted tabular-nums">
                  {formatDate(item.createdAt)}
                </time>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
