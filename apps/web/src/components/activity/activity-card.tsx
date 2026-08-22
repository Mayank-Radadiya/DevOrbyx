import { GitPullRequest, MessageSquare, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { buttonVariants } from "@/components/ui/button";
import { formatRelativeTime } from "@/lib/date-utils";
import { safeGithubUrl, STATUS_BADGES, type AiActionEntry } from "@/lib/activity";
import { cn } from "@/lib/utils";

const ACTION_TYPE_META: Record<
  AiActionEntry["actionType"],
  { label: string; icon: typeof GitPullRequest }
> = {
  pr_review: { label: "PR Review", icon: GitPullRequest },
  issue_triage: { label: "Issue Triage", icon: MessageSquare },
};

export function ActivityCard({ action }: { action: AiActionEntry }) {
  const typeMeta = ACTION_TYPE_META[action.actionType] ?? {
    label: "AI Action",
    icon: MessageSquare,
  };
  const TypeIcon = typeMeta.icon;
  const badge = STATUS_BADGES[action.status] ?? {
    label: action.status,
    variant: "secondary" as const,
  };
  const githubUrl = safeGithubUrl(action.githubUrl);

  return (
    <Card className="border-border/80 shadow-sm transition-shadow hover:shadow-md">
      <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <span
            className={cn(
              "mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md",
              action.actionType === "pr_review"
                ? "bg-primary/8 text-primary"
                : "bg-info/8 text-info-foreground"
            )}
            aria-hidden="true"
          >
            <TypeIcon className="size-4.5" />
          </span>

          <div className="min-w-0 flex-1 space-y-1">
            {/* Header: type icon + repo name + GitHub number */}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="text-sm font-medium text-foreground">{typeMeta.label}</span>
              <span aria-hidden="true" className="text-muted-foreground/60">
                ·
              </span>
              <span className="truncate text-sm text-muted-foreground">
                {action.repoName ?? "Unknown Repository"}
              </span>
              <Badge variant="outline" className="font-mono text-[11px] font-normal">
                #{action.githubNumber}
              </Badge>
              <Badge variant={badge.variant}>{badge.label}</Badge>
            </div>

            {/* AI conclusion */}
            <p className="text-sm leading-relaxed text-muted-foreground">{action.summary}</p>

            <time
              dateTime={new Date(action.createdAt).toISOString()}
              className="block text-xs text-muted-foreground/70"
            >
              {formatRelativeTime(action.createdAt)}
            </time>
          </div>
        </div>

        {/* Safe external link — sanitized in lib/activity.ts (https + github.com only) */}
        {githubUrl ? (
          <a
            href={githubUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(buttonVariants({ variant: "outline", size: "sm" }), "shrink-0")}
            aria-label={`View ${typeMeta.label.toLowerCase()} #${action.githubNumber} on GitHub`}
          >
            View on GitHub
            <ExternalLink className="size-3.5" />
          </a>
        ) : null}
      </CardContent>
    </Card>
  );
}
