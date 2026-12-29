import { GitPullRequest, MessageSquare, ExternalLink } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { safeGithubUrl, STATUS_BADGES, type AiActionEntry } from "@/lib/activity";

const ACTION_TYPE_META: Record<
  AiActionEntry["actionType"],
  { label: string; icon: typeof GitPullRequest }
> = {
  pr_review: { label: "PR Review", icon: GitPullRequest },
  issue_triage: { label: "Issue Triage", icon: MessageSquare },
};

const activityDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
  timeZone: "UTC",
});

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
  const timestamp = new Date(action.createdAt);

  return (
    <li className="grid min-w-0 gap-3 px-4 py-4 sm:grid-cols-[9rem_minmax(0,1fr)] sm:px-6">
      <time
        dateTime={timestamp.toISOString()}
        className="text-caption text-text-muted tabular-nums sm:pt-1"
      >
        {activityDate.format(timestamp)} UTC
      </time>
      <div className="flex min-w-0 items-start gap-3">
        <span
          className="grid size-8 shrink-0 place-items-center rounded-md bg-surface text-text-muted"
          aria-hidden="true"
        >
          <TypeIcon className="size-4" />
        </span>
        <div className="grid min-w-0 flex-1 gap-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-ui font-medium text-text">{typeMeta.label}</span>
            <Badge size="sm" variant={badge.variant === "destructive" ? "error" : badge.variant}>
              {badge.label}
            </Badge>
          </div>
          <p className="min-w-0 truncate text-caption text-text-muted" title={action.repoName ?? undefined}>
            {action.repoName ?? "Unknown Repository"} <span className="font-mono">#{action.githubNumber}</span>
          </p>
          <p className="max-w-prose text-ui text-text wrap-anywhere">{action.summary}</p>
          {githubUrl ? (
            <a
              href={githubUrl}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonVariants({ variant: "link", size: "sm", className: "-ms-2 w-fit min-h-(--target)" })}
              aria-label={`View ${typeMeta.label.toLowerCase()} #${action.githubNumber} on GitHub`}
            >
              View on GitHub
              <ExternalLink aria-hidden="true" className="size-3.5" />
            </a>
          ) : null}
        </div>
      </div>
    </li>
  );
}
