import { GitPullRequest, MessageSquare, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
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

/** Renders a ledger entry and its GitHub link when the URL is safe. */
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
    <li className="flex min-w-0 flex-col items-start gap-3 px-4 py-4 sm:flex-row sm:justify-between">
      <div className="flex min-w-0 items-start gap-3">
        <span
          className="flex size-9 shrink-0 items-center justify-center rounded-full bg-surface text-muted-foreground"
          aria-hidden="true"
        >
          <TypeIcon className="size-4" />
        </span>

        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-medium text-foreground">{typeMeta.label}</span>
            <span className="min-w-0 text-sm text-muted-foreground wrap-anywhere">
              {action.repoName ?? "Unknown Repository"}
            </span>
            <span className="text-xs text-muted-foreground tabular-nums">
              #{action.githubNumber}
            </span>
            <Badge size="sm" variant={badge.variant === "destructive" ? "error" : badge.variant}>
              {badge.label}
            </Badge>
          </div>

          <p className="max-w-prose text-sm text-foreground wrap-anywhere">{action.summary}</p>

          <time
            dateTime={new Date(action.createdAt).toISOString()}
            className="block text-xs text-muted-foreground tabular-nums"
          >
            {formatRelativeTime(action.createdAt)}
          </time>
        </div>
      </div>

      {githubUrl ? (
        <a
          href={githubUrl}
          target="_blank"
          rel="noopener noreferrer"
          className={cn(buttonVariants({ variant: "outline" }), "ml-12 sm:ml-0")}
          aria-label={`View ${typeMeta.label.toLowerCase()} #${action.githubNumber} on GitHub`}
        >
          View on GitHub
          <ExternalLink aria-hidden="true" className="size-3.5" />
        </a>
      ) : null}
    </li>
  );
}
