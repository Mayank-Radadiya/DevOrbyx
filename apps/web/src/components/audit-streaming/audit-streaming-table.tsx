"use client";

import { useState } from "react";
import {
  Shield,
  Plus,
  Trash2,
  AlertTriangle,
  Radio,
  CheckCircle2,
  PauseCircle,
  Lock,
} from "lucide-react";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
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
import { formatAuditTimestamp } from "@/lib/date-utils";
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
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 text-destructive font-semibold">
          <AlertTriangle className="size-5 text-destructive" />
          <span>Remove SIEM Destination</span>
        </DialogTitle>
        <DialogDescription className="space-y-2 pt-1 text-sm text-muted-foreground">
          <span>Are you sure you want to remove this streaming endpoint?</span>
          <span
            className="block truncate font-mono font-semibold text-foreground"
            data-testid="delete-destination-url-label"
          >
            {destinationUrl}
          </span>
          <span className="block text-destructive font-medium pt-1">
            DevOrbit will immediately cease forwarding audit logs to this endpoint. The stored
            encrypted credentials will be permanently destroyed.
          </span>
        </DialogDescription>
      </DialogHeader>

      <DialogFooter className="gap-2 sm:gap-0 pt-2">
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
      <DialogContent className="max-w-md" data-testid="delete-destination-modal">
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
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Radio className="size-4 text-emerald-500 animate-pulse" />
          <span>Real-time SIEM event streaming active for Enterprise tier</span>
        </div>

        <Button
          onClick={() => setCreateOpen(true)}
          size="sm"
          className="gap-1.5 shadow-xs"
          data-testid="add-destination-button"
        >
          <Plus className="size-4" />
          <span>Add Destination</span>
        </Button>
      </div>

      {destinations.length === 0 ? (
        <div
          className="flex flex-col items-center justify-center rounded-lg border border-dashed border-border/80 p-8 text-center"
          data-testid="empty-destinations-state"
        >
          <div className="flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary mb-3">
            <Shield className="size-6" />
          </div>
          <h3 className="text-sm font-semibold text-foreground">No SIEM Destinations Configured</h3>
          <p className="mt-1 max-w-sm text-xs text-muted-foreground">
            Forward organization security audit logs in real-time directly to Datadog, Splunk, or
            custom HTTP webhooks.
          </p>
          <Button
            onClick={() => setCreateOpen(true)}
            variant="outline"
            size="sm"
            className="mt-4 gap-1.5"
            data-testid="empty-add-destination-button"
          >
            <Plus className="size-3.5" />
            <span>Configure First Destination</span>
          </Button>
        </div>
      ) : (
        <div className="rounded-md border border-border/80 overflow-hidden shadow-xs">
          <Table data-testid="audit-destinations-table">
            <TableHeader>
              <TableRow className="bg-muted/40 hover:bg-muted/40">
                <TableHead className="w-[140px] font-semibold text-xs">Provider</TableHead>
                <TableHead className="font-semibold text-xs">Endpoint Ingest URL</TableHead>
                <TableHead className="w-[130px] font-semibold text-xs">Auth Token</TableHead>
                <TableHead className="w-[110px] font-semibold text-xs">Status</TableHead>
                <TableHead className="w-[150px] font-semibold text-xs">Configured</TableHead>
                <TableHead className="w-[120px] text-right font-semibold text-xs">
                  Actions
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {destinations.map((dest) => (
                <TableRow
                  key={dest.id}
                  className="hover:bg-muted/30 transition-colors"
                  data-testid={`destination-row-${dest.id}`}
                >
                  <TableCell>
                    <Badge
                      variant={dest.provider === "datadog" ? "default" : "secondary"}
                      className="font-medium text-xs gap-1"
                    >
                      <span>{PROVIDER_LABELS[dest.provider] || dest.provider}</span>
                    </Badge>
                  </TableCell>

                  <TableCell className="max-w-xs font-mono text-xs text-foreground truncate">
                    <span title={dest.endpointUrl}>{dest.endpointUrl}</span>
                  </TableCell>

                  <TableCell>
                    <span
                      className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground bg-muted px-2 py-0.5 rounded"
                      title="Encrypted with AES-256-GCM"
                    >
                      <Lock className="size-3 text-emerald-500" />
                      <span>{dest.authToken || "••••••••"}</span>
                    </span>
                  </TableCell>

                  <TableCell>
                    {dest.isActive ? (
                      <Badge
                        variant="outline"
                        className="bg-emerald-500/10 text-emerald-600 border-emerald-500/20 text-xs font-normal gap-1"
                      >
                        <CheckCircle2 className="size-3 text-emerald-500" />
                        <span>Active</span>
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="bg-amber-500/10 text-amber-600 border-amber-500/20 text-xs font-normal gap-1"
                      >
                        <PauseCircle className="size-3 text-amber-500" />
                        <span>Paused</span>
                      </Badge>
                    )}
                  </TableCell>

                  <TableCell className="text-xs text-muted-foreground whitespace-nowrap">
                    {formatAuditTimestamp(dest.createdAt)}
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
                        data-testid={`toggle-destination-${dest.id}`}
                      >
                        {dest.isActive ? "Pause" : "Resume"}
                      </Button>

                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => setDeleteTarget(dest)}
                        className="h-8 w-8 p-0 text-muted-foreground hover:text-destructive transition-colors"
                        title="Delete destination"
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
          </Table>
        </div>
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
