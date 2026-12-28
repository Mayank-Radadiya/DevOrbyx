import { AlertCircle, CheckCircle2, Clock, Loader2 } from "lucide-react";
import type { Repo } from "@/db";
import { Badge } from "@/components/ui/badge";

const pending = { label: "Pending", icon: Clock, variant: "secondary", id: "pending" } as const;
const statusDetails = {
  pending,
  in_progress: { label: "Ingesting...", icon: Loader2, variant: "info", id: "in-progress" },
  indexing: { label: "Indexing", icon: Loader2, variant: "info", id: "indexing" },
  ready: { label: "Ready", icon: CheckCircle2, variant: "success", id: "ready" },
  completed: { label: "Ready", icon: CheckCircle2, variant: "success", id: "completed" },
  partial_success: {
    label: "Partial",
    icon: CheckCircle2,
    variant: "warning",
    id: "partial-success",
  },
  error: { label: "Error", icon: AlertCircle, variant: "error", id: "error" },
  failed: { label: "Error", icon: AlertCircle, variant: "error", id: "failed" },
} as const;

/** Shows the repository ingestion status using the workspace palette. */
export function RepoConnectStatusBadge({ status }: { status: Repo["ingestionStatus"] }) {
  const {
    label,
    icon: Icon,
    variant,
    id,
  } = Object.hasOwn(statusDetails, status) ? statusDetails[status] : pending;

  return (
    <Badge variant={variant} className="text-xs" data-testid={`status-badge-${id}`}>
      <Icon
        aria-hidden="true"
        className={Icon === Loader2 ? "size-3 motion-safe:animate-spin" : "size-3"}
      />
      {label}
    </Badge>
  );
}
