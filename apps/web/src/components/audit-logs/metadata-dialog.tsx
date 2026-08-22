"use client";

import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogPopup,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogPanel,
} from "@/components/ui/dialog";
import { formatAuditTimestamp } from "@/lib/date-utils";
import { formatActionLabel, hasMetadata, type AuditLogEntry } from "@/lib/audit-logs";

interface AuditLogMetadataDialogProps {
  log: AuditLogEntry | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function AuditLogMetadataDialog({ log, open, onOpenChange }: AuditLogMetadataDialogProps) {
  const metadata = log?.metadata ?? {};

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup>
        <DialogHeader>
          <DialogTitle>{log ? formatActionLabel(log.action) : "Event Details"}</DialogTitle>
          <DialogDescription>
            {log
              ? `${log.targetType}${log.targetId ? `: ${log.targetId}` : ""} · ${formatAuditTimestamp(log.createdAt)}`
              : "Immutable audit event details."}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {hasMetadata({ metadata }) ? (
            <pre className="overflow-x-auto rounded-lg border border-border/80 bg-muted/50 p-4 font-mono text-xs leading-relaxed text-foreground">
              <code data-testid="audit-metadata-json">{JSON.stringify(metadata, null, 2)}</code>
            </pre>
          ) : (
            <p className="text-muted-foreground text-sm">No additional metadata for this event.</p>
          )}
          <div className="pt-4">
            <Badge variant="secondary" className="font-mono text-[11px]">
              Read-only
            </Badge>
          </div>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
