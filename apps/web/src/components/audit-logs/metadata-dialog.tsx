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
import { formatSettingsTimestamp } from "@/components/settings/settings-timestamp";
import { formatActionLabel, hasMetadata, type AuditLogEntry } from "@/lib/audit-logs";

interface AuditLogMetadataDialogProps {
  log: AuditLogEntry | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** Displays the selected audit event’s metadata in a dialog. */
export function AuditLogMetadataDialog({ log, open, onOpenChange }: AuditLogMetadataDialogProps) {
  const metadata = log?.metadata ?? {};

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogPopup className="motion-reduce:transition-none">
        <DialogHeader className="pe-14">
          <DialogTitle>{log ? formatActionLabel(log.action) : "Event Details"}</DialogTitle>
          <DialogDescription>
            {log
              ? `${log.targetType}${log.targetId ? `: ${log.targetId}` : ""} · ${formatSettingsTimestamp(log.createdAt)}`
              : "Immutable audit event details."}
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          {hasMetadata({ metadata }) ? (
            <pre className="max-h-72 overflow-auto whitespace-pre-wrap wrap-anywhere rounded-lg border border-border bg-surface p-4 font-mono text-xs leading-relaxed text-foreground">
              <code data-testid="audit-metadata-json">{JSON.stringify(metadata, null, 2)}</code>
            </pre>
          ) : (
            <p className="text-muted-foreground text-sm">No additional metadata for this event.</p>
          )}
          <div className="pt-4">
            <Badge variant="secondary" className="font-mono text-xs tabular-nums">
              Read-only
            </Badge>
          </div>
        </DialogPanel>
      </DialogPopup>
    </Dialog>
  );
}
