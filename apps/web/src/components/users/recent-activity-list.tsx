import { ExternalLink, History } from "lucide-react";
import { RunStatusBadge } from "@/components/runs/run-status-badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ProfileActivityItem } from "@/lib/users/stats";

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Recent runs + merged PRs timeline. Unresolvable repos render redacted. */
export function RecentActivityList({ activities }: { activities: ProfileActivityItem[] }) {
  return (
    <Card className="border-border/80 bg-card shadow-xs" data-testid="recent-activity">
      <CardHeader className="pb-4">
        <CardTitle className="flex items-center gap-2 text-base font-semibold text-foreground">
          <History className="size-4 text-primary" aria-hidden />
          <span>Recent activity</span>
        </CardTitle>
        <CardDescription className="text-xs">Latest runs and merged pull requests.</CardDescription>
      </CardHeader>
      <CardContent>
        {activities.length === 0 ? (
          <div
            data-testid="recent-activity-empty"
            className="flex flex-col items-center justify-center rounded-lg border border-dashed p-8 text-center"
          >
            <p className="text-sm text-muted-foreground">
              This user hasn&apos;t made any AI-assisted contributions yet.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-border/60">
            {activities.map((item) => (
              <div
                key={item.id}
                data-testid="recent-activity-item"
                className="flex items-center justify-between gap-3 px-1 py-3"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <RunStatusBadge status={item.status} />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-foreground">
                      {item.issueTitle ?? `Run ${item.id.slice(0, 8)}`}
                    </p>
                    <p className="truncate font-mono text-[11px] text-muted-foreground">
                      {item.repoFullName ?? "private repository"}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2 pl-2">
                  {item.prUrl && (
                    <a
                      href={item.prUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex items-center gap-1 font-mono text-[11px] text-primary hover:underline"
                    >
                      <ExternalLink className="size-3" aria-hidden />
                      <span>{item.prNumber != null ? `PR #${item.prNumber}` : "PR"}</span>
                    </a>
                  )}
                  <span className="font-mono text-[11px] text-muted-foreground">
                    {formatDate(item.createdAt)}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
