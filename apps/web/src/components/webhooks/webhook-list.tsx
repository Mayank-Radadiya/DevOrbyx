"use client";

import { useState } from "react";
import { Plus, Trash2, History, AlertTriangle } from "lucide-react";
import { TableHeader, TableBody, TableRow, TableHead, TableCell } from "@/components/ui/table";
import { AuditSettingsTable, WEBHOOK_COLUMNS } from "@/components/audit/settings-table";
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
import type { SerializedSafeWebhook } from "@/lib/validations/webhook";
import { CreateWebhookDialog } from "./create-webhook-dialog";
import { DeliveryLogsSheet } from "./delivery-logs-sheet";

export interface WebhookListProps {
  orgId: string;
  /** Server-rendered webhook rows (createdAt serialized to ISO strings). */
  initialWebhooks?: SerializedSafeWebhook[] | null;
}

/**
 * Standalone Delete Confirmation Content for testing and direct rendering.
 */
export function DeleteWebhookContent({
  webhookUrl,
  onConfirm,
  onCancel,
  isDeleting = false,
}: {
  webhookUrl: string;
  onConfirm: () => Promise<void> | void;
  onCancel: () => void;
  isDeleting?: boolean;
}) {
  return (
    <div className="space-y-4" data-testid="delete-webhook-content">
      <DialogHeader className="pe-14">
        <DialogTitle className="flex items-center gap-2 text-destructive font-semibold">
          <AlertTriangle className="size-5 text-destructive" />
          <span>Delete Outbound Webhook</span>
        </DialogTitle>
        <DialogDescription className="space-y-2 pt-1 text-sm text-muted-foreground">
          <span>Are you sure you want to delete</span>
          <span
            className="block wrap-anywhere font-mono font-semibold text-foreground"
            data-testid="delete-webhook-url-label"
          >
            {webhookUrl}
          </span>
          <span className="block text-destructive font-medium pt-1">
            DevOrbyx will stop delivering events immediately, and the signing secret and delivery
            history will be permanently destroyed.
          </span>
        </DialogDescription>
      </DialogHeader>

      <DialogFooter className="gap-2 pt-2">
        <Button
          type="button"
          variant="outline"
          disabled={isDeleting}
          onClick={onCancel}
          data-testid="cancel-delete-webhook-button"
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="destructive"
          loading={isDeleting}
          disabled={isDeleting}
          onClick={onConfirm}
          data-testid="confirm-delete-webhook-button"
          className="gap-1.5"
        >
          <Trash2 className="size-3.5" />
          <span>Delete Webhook</span>
        </Button>
      </DialogFooter>
    </div>
  );
}

/** Lists safe endpoint metadata and existing webhook management actions. */
export function WebhookList({ orgId, initialWebhooks }: WebhookListProps) {
  const [webhooks, setWebhooks] = useState<SerializedSafeWebhook[]>(initialWebhooks ?? []);
  const [addOpen, setAddOpen] = useState(false);
  const [logsWebhook, setLogsWebhook] = useState<SerializedSafeWebhook | null>(null);
  const [logsOpen, setLogsOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SerializedSafeWebhook | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const openLogs = (webhook: SerializedSafeWebhook) => {
    setLogsWebhook(webhook);
    setLogsOpen(true);
  };

  const handleCreated = (webhook: SerializedSafeWebhook) => {
    // Optimistic prepend; the API response is already the source of truth here
    setWebhooks((prev) => [webhook, ...prev]);
  };

  /**
   * Optimistic delete: remove from the table immediately, restore on failure.
   */
  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    const previous = webhooks;

    setIsDeleting(true);
    setWebhooks((prev) => prev.filter((w) => w.id !== target.id));

    let res: Response | undefined;
    try {
      res = await fetch(`/api/orgs/${orgId}/webhooks/${target.id}`, { method: "DELETE" });
      const data = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
      };

      if (!res.ok || !data.success) {
        throw new Error(data.error || "Failed to delete webhook.");
      }

      toastManager.add({
        title: "Webhook Deleted",
        description: "Outbound endpoint removed successfully.",
        type: "success",
      });

      if (logsWebhook?.id === target.id) {
        setLogsOpen(false);
        setLogsWebhook(null);
      }
      setDeleteOpen(false);
      setDeleteTarget(null);
    } catch (err) {
      setWebhooks(previous);
      toastManager.add({
        title: "Deletion Failed",
        description:
          err instanceof Error
            ? err.message
            : "Could not connect to webhook service. Please try again.",
        type: "error",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="webhook-list">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm tabular-nums text-muted-foreground">
          {webhooks.length} {webhooks.length === 1 ? "endpoint" : "endpoints"}
        </p>
        <Button
          size="sm"
          className="gap-1.5 self-start sm:self-auto"
          onClick={() => setAddOpen(true)}
          data-testid="add-webhook-button"
        >
          <Plus className="size-3.5" />
          <span>Add Webhook</span>
        </Button>
      </div>

      {webhooks.length === 0 ? (
        <EmptyState
          heading="h3"
          className="rounded-xl border border-hairline bg-background"
          title="No webhooks configured."
          description="Add an endpoint to receive signed event payloads when subscribed events occur."
        />
      ) : (
        <AuditSettingsTable label="Outbound webhook endpoints">
          <TableHeader className="bg-surface">
            <TableRow>
              {WEBHOOK_COLUMNS.map((column) => (
                <TableHead key={column} scope="col">
                  {column}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {webhooks.map((webhook) => (
              <TableRow key={webhook.id} data-testid={`webhook-row-${webhook.id}`}>
                <TableCell className="max-w-72">
                  <span
                    className="block truncate font-mono text-xs text-muted-foreground"
                    title={webhook.url}
                    data-testid={`webhook-url-${webhook.id}`}
                  >
                    {webhook.url}
                  </span>
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap gap-1">
                    {webhook.events.map((event) => (
                      <Badge
                        key={event}
                        variant="secondary"
                        className="font-mono text-xs font-normal"
                      >
                        {event}
                      </Badge>
                    ))}
                  </div>
                </TableCell>
                <TableCell className="whitespace-nowrap text-muted-foreground text-xs tabular-nums">
                  {formatSettingsTimestamp(webhook.createdAt)}
                </TableCell>
                <TableCell>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="gap-1.5"
                      onClick={() => openLogs(webhook)}
                      aria-label={`View delivery logs for ${webhook.url}`}
                      data-testid={`view-logs-${webhook.id}`}
                    >
                      <History className="size-3.5" />
                      <span>View Logs</span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="text-destructive hover:text-destructive"
                      disabled={isDeleting}
                      onClick={() => {
                        setDeleteTarget(webhook);
                        setDeleteOpen(true);
                      }}
                      aria-label={`Delete webhook ${webhook.url}`}
                      data-testid={`delete-webhook-${webhook.id}`}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </AuditSettingsTable>
      )}

      <CreateWebhookDialog
        orgId={orgId}
        open={addOpen}
        onOpenChange={setAddOpen}
        onCreated={handleCreated}
      />

      <DeliveryLogsSheet webhook={logsWebhook} open={logsOpen} onOpenChange={setLogsOpen} />

      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent
          className="overflow-y-auto motion-reduce:transition-none sm:max-w-md"
          data-testid="delete-webhook-dialog-content"
        >
          <DeleteWebhookContent
            webhookUrl={deleteTarget?.url ?? ""}
            onConfirm={handleConfirmDelete}
            onCancel={() => setDeleteOpen(false)}
            isDeleting={isDeleting}
          />
        </DialogContent>
      </Dialog>
    </div>
  );
}
