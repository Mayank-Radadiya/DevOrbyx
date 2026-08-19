import { CheckCircle2, Clock, AlertCircle } from "lucide-react";
import type { RepoIngestionStatus } from "@/db";
import { Badge } from "@/components/ui/badge";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

interface RepoStatusBadgeProps {
  status: RepoIngestionStatus | string;
  className?: string;
}

/**
 * Visual badge representing the ingestion lifecycle status of an activated repository.
 * - pending: Gray/Amber neutral badge with Clock icon
 * - indexing: Sky/Blue badge with spinning loader and beacon
 * - ready: Emerald/Green badge with CheckCircle2 icon
 * - error: Rose/Destructive badge with AlertCircle icon
 */
export function RepoStatusBadge({ status, className }: RepoStatusBadgeProps) {
  switch (status) {
    case "ready":
      return (
        <Badge
          variant="outline"
          className={cn(
            "gap-1.5 font-medium border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
            className
          )}
          data-testid="status-badge-ready"
        >
          <CheckCircle2 className="size-3 text-emerald-500" />
          <span>Ready</span>
        </Badge>
      );

    case "indexing":
      return (
        <Badge
          variant="outline"
          className={cn(
            "gap-1.5 font-medium border-sky-500/30 bg-sky-500/10 text-sky-600 dark:text-sky-400 animate-pulse",
            className
          )}
          data-testid="status-badge-indexing"
        >
          <Spinner className="size-3 text-sky-500" />
          <span>Indexing</span>
        </Badge>
      );

    case "error":
      return (
        <Badge
          variant="outline"
          className={cn(
            "gap-1.5 font-medium border-destructive/30 bg-destructive/10 text-destructive dark:text-destructive",
            className
          )}
          data-testid="status-badge-error"
        >
          <AlertCircle className="size-3 text-destructive" />
          <span>Error</span>
        </Badge>
      );

    case "pending":
    default:
      return (
        <Badge
          variant="outline"
          className={cn(
            "gap-1.5 font-medium border-muted-foreground/30 bg-muted/40 text-muted-foreground",
            className
          )}
          data-testid="status-badge-pending"
        >
          <Clock className="size-3 text-muted-foreground" />
          <span>Pending</span>
        </Badge>
      );
  }
}
