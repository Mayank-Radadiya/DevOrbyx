"use client";

import { useState } from "react";
import { Plus, Trash2, AlertTriangle, CheckCircle2, PauseCircle, Lock } from "lucide-react";
import { TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { AUDIT_STREAMING_COLUMNS, AuditSettingsTable } from "@/components/audit/settings-table";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { toastManager } from "@/components/ui/toast";
import { formatSettingsTimestamp } from "@/components/settings/settings-timestamp";
import type {
  AuditDestinationProvider,
  SerializedSafeAuditDestination,
} from "@/lib/validations/audit-destination";
import { CreateDestinationDialog } from "./create-destination-dialog";

export interface AuditStreamingTableProps {
  orgId: string;
  orgSlug: string;
  initialDestinations?: SerializedSafeAuditDestination[] | null;
}

const PROVIDER_LABELS: Record<AuditDestinationProvider, string> = {
  datadog: "Datadog",
  splunk: "Splunk HEC",
  custom_webhook: "Custom Webhook",
};

/** Identifies the destination and explains the effect of removing it. */
export function DeleteDestinationContent({
  destinationUrl,
  onConfirm,
  onCancel,
  isDeleting = false,
}: {
  destinationUrl: string;
  onConfirm: () => Promise<void> | void;
  onCancel: () => void;
  isDeleting?: boolean;
}) {
  return (
    <div className="space-y-4" data-testid="delete-destination-content">
      <DialogHeader className="pe-14">
        <DialogTitle className="flex items-center gap-2 text-destructive font-semibold">
          <AlertTriangle className="size-5 text-destructive" />
          <span>Remove SIEM Destination</span>
        </DialogTitle>
        <DialogDescription className="space-y-2 pt-1 text-sm text-muted-foreground">
          <span>Are you sure you want to remove this streaming endpoint?</span>
          <span
            className="block wrap-anywhere font-mono font-semibold text-foreground"
            data-testid="delete-destination-url-label"
          >
            {destinationUrl}
          </span>
          <span className="block text-destructive font-medium pt-1">
            DevOrbyx will immediately cease forwarding audit logs to this endpoint. The stored
            encrypted credentials will be permanently destroyed.
          </span>
        </DialogDescription>
      </DialogHeader>

      <DialogFooter className="gap-2 pt-2">
        <Button
          type="button"
          variant="outline"
          disabled={isDeleting}
          onClick={onCancel}
          data-testid="cancel-delete-destination-button"
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="destructive"
          loading={isDeleting}
          disabled={isDeleting}
          onClick={onConfirm}
          data-testid="confirm-delete-destination-button"
          className="gap-1.5"
        >
          <Trash2 className="size-3.5" />
          <span>Remove Endpoint</span>
        </Button>
      </DialogFooter>
    </div>
  );
}

/** Presents the removal confirmation for the selected destination. */
export function DeleteDestinationDialog({
  destination,
  open,
  onOpenChange,
  onConfirm,
  isDeleting,
}: {
  destination: SerializedSafeAuditDestination | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => Promise<void>;
  isDeleting: boolean;
}) {
  if (!destination) return null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="overflow-y-auto motion-reduce:transition-none sm:max-w-md"
        data-testid="delete-destination-modal"
      >
        <DeleteDestinationContent
          destinationUrl={destination.endpointUrl}
          onConfirm={onConfirm}
          onCancel={() => onOpenChange(false)}
          isDeleting={isDeleting}
        />
      </DialogContent>
    </Dialog>
  );
}

/** Lists masked SIEM destinations and their existing management actions. */
export function AuditStreamingTable({ orgId, initialDestinations = [] }: AuditStreamingTableProps) {
  const [destinations, setDestinations] = useState<SerializedSafeAuditDestination[]>(
    initialDestinations || []
  );
  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SerializedSafeAuditDestination | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const handleCreated = (newDest: SerializedSafeAuditDestination) => {
    setDestinations((prev) => [...prev, newDest]);
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setIsDeleting(true);

    try {
      const res = await fetch(`/api/orgs/${orgId}/audit-destinations/${deleteTarget.id}`, {
        method: "DELETE",
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to remove destination");
      }

      setDestinations((prev) => prev.filter((d) => d.id !== deleteTarget.id));
      toastManager.add({
        title: "Destination Removed",
        description: "SIEM streaming endpoint has been permanently deleted.",
        type: "success",
      });
      setDeleteTarget(null);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to remove destination";
      toastManager.add({
        title: "Deletion Failed",
        description: message,
        type: "error",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleToggleActive = async (dest: SerializedSafeAuditDestination) => {
    const nextState = !dest.isActive;
    setTogglingId(dest.id);

    try {
      const res = await fetch(`/api/orgs/${orgId}/audit-destinations/${dest.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isActive: nextState }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || "Failed to toggle status");
      }

      const updated = await res.json();
      setDestinations((prev) =>
        prev.map((d) => (d.id === dest.id ? { ...d, isActive: updated.isActive } : d))
      );

      toastManager.add({
        title: nextState ? "Streaming Resumed" : "Streaming Paused",
        description: nextState
          ? `Audit log forwarding enabled for ${PROVIDER_LABELS[dest.provider]}.`
          : `Audit log forwarding paused for ${PROVIDER_LABELS[dest.provider]}.`,
        type: "info",
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to update destination state";
      toastManager.add({
        title: "Status Update Failed",
        description: message,
        type: "error",
      });
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="space-y-4" data-testid="audit-streaming-table-container">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm tabular-nums text-muted-foreground">
          {destinations.length} {destinations.length === 1 ? "destination" : "destinations"}
        </p>

        <Button
          onClick={() => setCreateOpen(true)}
          size="sm"
          className="gap-1.5"
          data-testid="add-destination-button"
        >
          <Plus className="size-4" />
          <span>Add Destination</span>
        </Button>
      </div>

      {destinations.length === 0 ? (
        <EmptyState
          heading="h3"
          className="rounded-xl border border-hairline bg-background"
          data-testid="empty-destinations-state"
          title="No SIEM Destinations Configured"
          description="Forward organization security audit logs in real-time directly to Datadog, Splunk, or custom HTTPS webhooks."
          action={
            <Button
              onClick={() => setCreateOpen(true)}
              variant="outline"
              size="sm"
              data-testid="empty-add-destination-button"
            >
              <Plus aria-hidden="true" className="size-4" />
              Configure First Destination
            </Button>
          }
        />
      ) : (
        <AuditSettingsTable
          label="SIEM streaming destinations"
          data-testid="audit-destinations-table"
        >
          <TableHeader className="bg-surface">
            <TableRow>
              {AUDIT_STREAMING_COLUMNS.map((column) => (
                <TableHead
                  key={column}
                  scope="col"
                  className={column === "Actions" ? "text-right" : undefined}
                >
                  {column}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {destinations.map((dest) => (
              <TableRow key={dest.id} data-testid={`destination-row-${dest.id}`}>
                <TableCell>
                  <Badge variant="secondary" className="font-medium text-xs gap-1">
                    <span>{PROVIDER_LABELS[dest.provider] || dest.provider}</span>
                  </Badge>
                </TableCell>

                <TableCell className="max-w-xs font-mono text-xs text-foreground truncate">
                  <span title={dest.endpointUrl}>{dest.endpointUrl}</span>
                </TableCell>

                <TableCell>
                  <span
                    className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground bg-surface px-2 py-0.5 rounded-md"
                    title="Encrypted with AES-256-GCM"
                  >
                    <Lock aria-hidden="true" className="size-3" />
                    <span>{dest.authToken || "••••••••"}</span>
                  </span>
                </TableCell>

                <TableCell>
                  {dest.isActive ? (
                    <Badge variant="success">
                      <CheckCircle2 aria-hidden="true" className="size-3" />
                      <span>Active</span>
                    </Badge>
                  ) : (
                    <Badge variant="warning">
                      <PauseCircle aria-hidden="true" className="size-3" />
                      <span>Paused</span>
                    </Badge>
                  )}
                </TableCell>

                <TableCell className="text-xs tabular-nums text-muted-foreground whitespace-nowrap">
                  {formatSettingsTimestamp(dest.createdAt)}
                </TableCell>

                <TableCell className="text-right">
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={togglingId === dest.id}
                      onClick={() => handleToggleActive(dest)}
                      className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground"
                      title={dest.isActive ? "Pause streaming" : "Resume streaming"}
                      aria-label={
                        dest.isActive
                          ? `Pause streaming to ${dest.endpointUrl}`
                          : `Resume streaming to ${dest.endpointUrl}`
                      }
                      data-testid={`toggle-destination-${dest.id}`}
                    >
                      {dest.isActive ? "Pause" : "Resume"}
                    </Button>

                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setDeleteTarget(dest)}
                      className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive"
                      title="Delete destination"
                      aria-label={`Delete destination ${dest.endpointUrl}`}
                      data-testid={`delete-destination-${dest.id}`}
                    >
                      <Trash2 className="size-4" />
                      <span className="sr-only">Delete</span>
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </AuditSettingsTable>
      )}

      <CreateDestinationDialog
        orgId={orgId}
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={handleCreated}
      />

      <DeleteDestinationDialog
        destination={deleteTarget}
        open={!!deleteTarget}
        onOpenChange={(open) => !open && setDeleteTarget(null)}
        onConfirm={handleDeleteConfirm}
        isDeleting={isDeleting}
      />
    </div>
  );
}
