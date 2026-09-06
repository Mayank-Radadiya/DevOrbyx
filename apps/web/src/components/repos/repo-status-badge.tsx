import { CheckCircle2, Clock, AlertCircle } from "lucide-react";
import type { RepoIngestionStatus } from "@/db";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

export interface RepoStatusBadgeProps {
  status: RepoIngestionStatus | string;
  className?: string;
  ingestingOnPending?: boolean;
}

/**
 * Visual badge representing the ingestion lifecycle status of an activated repository.
 * - pending: Gray/Amber neutral badge with Clock icon (or Ingesting... spinner when ingestingOnPending=true)
 * - in_progress: Sky badge with spinning loader and "Ingesting..."
 * - indexing: Sky badge with spinning loader and "Indexing"
 * - ready / completed: Emerald badge with CheckCircle2 icon and "Ready"
 * - partial_success: Amber badge with "Partial"
 * - error / failed: Rose/Destructive badge with AlertCircle icon and "Error"
 */
export function RepoStatusBadge({
  status,
  className,
  ingestingOnPending = false,
}: RepoStatusBadgeProps) {
  switch (status) {
    case "ready":
    case "completed":
      return (
        <Badge
          variant="outline"
          className={cn(
            "gap-1.5 font-mono text-[11px] font-medium border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 rounded-md px-2 py-0.5",
            className
          )}
          data-testid={`status-badge-${status}`}
        >
          <CheckCircle2 className="size-3 text-emerald-500" />
          <span>Ready</span>
        </Badge>
      );

    case "in_progress":
      return (
        <Badge
          variant="outline"
          className={cn(
            "gap-1.5 font-mono text-[11px] font-medium border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 animate-pulse rounded-md px-2 py-0.5",
            className
          )}
          data-testid="status-badge-in-progress"
        >
          <Spinner className="size-3 text-sky-500" />
          <span>Ingesting...</span>
        </Badge>
      );

    case "indexing":
      return (
        <Badge
          variant="outline"
          className={cn(
            "gap-1.5 font-mono text-[11px] font-medium border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 animate-pulse rounded-md px-2 py-0.5",
            className
          )}
          data-testid="status-badge-indexing"
        >
          <Spinner className="size-3 text-sky-500" />
          <span>Indexing</span>
        </Badge>
      );

    case "partial_success":
      return (
        <Badge
          variant="outline"
          className={cn(
            "gap-1.5 font-mono text-[11px] font-medium border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-md px-2 py-0.5",
            className
          )}
          data-testid="status-badge-partial-success"
        >
          <CheckCircle2 className="size-3 text-amber-500" />
          <span>Partial</span>
        </Badge>
      );

    case "error":
    case "failed":
      return (
        <Badge
          variant="outline"
          className={cn(
            "gap-1.5 font-mono text-[11px] font-medium border-destructive/30 bg-destructive/10 text-destructive dark:text-destructive rounded-md px-2 py-0.5",
            className
          )}
          data-testid={`status-badge-${status}`}
        >
          <AlertCircle className="size-3 text-destructive" />
          <span>Error</span>
        </Badge>
      );

    case "pending":
      if (ingestingOnPending) {
        return (
          <Badge
            variant="outline"
            className={cn(
              "gap-1.5 font-mono text-[11px] font-medium border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 animate-pulse rounded-md px-2 py-0.5",
              className
            )}
            data-testid="status-badge-in-progress"
          >
            <Spinner className="size-3 text-sky-500" />
            <span>Ingesting...</span>
          </Badge>
        );
      }
      return (
        <Badge
          variant="outline"
          className={cn(
            "gap-1.5 font-mono text-[11px] font-medium border-zinc-200 bg-zinc-100/80 text-zinc-600 dark:border-white/10 dark:bg-white/5 dark:text-zinc-400 rounded-md px-2 py-0.5",
            className
          )}
          data-testid="status-badge-pending"
        >
          <Clock className="size-3 text-zinc-400 dark:text-zinc-500" />
          <span>Pending</span>
        </Badge>
      );

    default:
      return (
        <Badge
          variant="outline"
          className={cn(
            "gap-1.5 font-mono text-[11px] font-medium border-zinc-200 bg-zinc-100/80 text-zinc-600 dark:border-white/10 dark:bg-white/5 dark:text-zinc-400 rounded-md px-2 py-0.5",
            className
          )}
          data-testid="status-badge-pending"
        >
          <Clock className="size-3 text-zinc-400 dark:text-zinc-500" />
          <span>Pending</span>
        </Badge>
      );
  }
}
