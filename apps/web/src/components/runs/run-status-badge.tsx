import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { getRunStatusMeta } from "@/lib/runs/status-meta";

/**
 * Canonical run status badge — maps all 21 statuses via lib/runs/status-meta.
 */
export function RunStatusBadge({ status, className }: { status: string; className?: string }) {
  const { label, variant } = getRunStatusMeta(status);
  return (
    <Badge variant={variant} className={cn("font-mono", className)}>
      {label}
    </Badge>
  );
}
