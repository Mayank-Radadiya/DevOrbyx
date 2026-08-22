"use client";

import { useCallback, useEffect, useState } from "react";
import { Webhook, Loader2, CheckCircle2, XCircle, ChevronDown } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatAuditTimestamp } from "@/lib/date-utils";
import { handleApiError } from "@/lib/utils/error-handler";
import type { SerializedSafeWebhook, WebhookDeliveryEntry } from "@/lib/validations/webhook";

export interface DeliveryLogsSheetProps {
  webhook: SerializedSafeWebhook | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/**
 * Presentational delivery-log list — exported for direct rendering and testing.
 */
export function DeliveryLogsContent({
  webhookUrl,
  deliveries,
  isLoading = false,
  error = null,
  expandedId,
  onToggleExpand,
  onRetry,
}: {
  webhookUrl: string;
  deliveries: WebhookDeliveryEntry[] | null;
  isLoading?: boolean;
  error?: string | null;
  expandedId?: string | null;
  onToggleExpand?: (id: string) => void;
  onRetry?: () => void;
}) {
  return (
    <div className="flex flex-col gap-4" data-testid="delivery-logs-content">
      <div className="space-y-1 border-b border-border/60 pb-4">
        <h2 className="flex items-center gap-2 text-lg font-semibold text-foreground">
          <Webhook className="size-5 text-primary" />
          <span>Delivery Logs</span>
        </h2>
        <p
          className="truncate font-mono text-xs text-muted-foreground"
          title={webhookUrl}
          data-testid="delivery-logs-webhook-url"
        >
          {webhookUrl}
        </p>
        <p className="text-muted-foreground text-xs">
          Most recent outbound attempts, newest first. Click a row to inspect the raw payload.
        </p>
      </div>

      {error ? (
        <div className="flex flex-col items-center gap-3 py-8 text-center">
          <p className="text-muted-foreground text-sm">{error}</p>
          {onRetry && (
            <Button
              variant="outline"
              size="sm"
              onClick={onRetry}
              data-testid="retry-deliveries-button"
            >
              Retry
            </Button>
          )}
        </div>
      ) : isLoading ? (
        <div className="flex items-center gap-2 py-8 text-muted-foreground text-sm">
          <Loader2 className="size-3.5 animate-spin" />
          Loading delivery history…
        </div>
      ) : !deliveries || deliveries.length === 0 ? (
        <div className="flex flex-col items-center gap-1 py-8 text-center">
          <Webhook className="text-muted-foreground/60 size-6" />
          <p className="text-muted-foreground text-sm">No deliveries recorded yet.</p>
          <p className="text-muted-foreground/80 text-xs">
            Attempts will appear here after a subscribed event fires.
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-2" data-testid="delivery-logs-list">
          {deliveries.map((delivery) => {
            const isExpanded = expandedId === delivery.id;
            return (
              <li
                key={delivery.id}
                className="overflow-hidden rounded-lg border border-border/80 bg-background"
                data-testid={`delivery-row-${delivery.id}`}
              >
                <button
                  type="button"
                  onClick={() => onToggleExpand?.(delivery.id)}
                  aria-expanded={isExpanded}
                  className="flex w-full items-center justify-between gap-3 p-3 text-left transition-colors hover:bg-muted/50"
                  data-testid={`delivery-toggle-${delivery.id}`}
                >
                  <span className="flex min-w-0 flex-col gap-1">
                    <Badge variant="secondary" className="w-fit font-mono text-[11px] font-normal">
                      {delivery.eventType}
                    </Badge>
                    <span className="whitespace-nowrap text-muted-foreground text-xs">
                      {formatAuditTimestamp(delivery.createdAt)}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    {delivery.success ? (
                      <Badge
                        variant="outline"
                        className="gap-1 border-emerald-500/40 text-emerald-600 dark:text-emerald-400"
                        data-testid={`delivery-status-${delivery.id}`}
                      >
                        <CheckCircle2 className="size-3" />
                        {delivery.statusCode ?? "OK"}
                      </Badge>
                    ) : (
                      <Badge
                        variant="outline"
                        className="gap-1 border-red-500/40 text-red-600 dark:text-red-400"
                        data-testid={`delivery-status-${delivery.id}`}
                      >
                        <XCircle className="size-3" />
                        {delivery.statusCode ?? "Failed"}
                      </Badge>
                    )}
                    <ChevronDown
                      className={`size-4 text-muted-foreground transition-transform ${isExpanded ? "rotate-180" : ""}`}
                    />
                  </span>
                </button>

                {isExpanded && (
                  <div
                    className="space-y-3 border-t border-border/60 bg-muted/30 p-3"
                    data-testid={`delivery-detail-${delivery.id}`}
                  >
                    <div className="space-y-1">
                      <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                        Payload
                      </span>
                      <pre className="max-h-48 overflow-auto rounded-md border border-border/60 bg-background p-2 font-mono text-xs break-all whitespace-pre-wrap">
                        {JSON.stringify(delivery.payload ?? null, null, 2)}
                      </pre>
                    </div>
                    <div className="space-y-1">
                      <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                        Response Body
                      </span>
                      <pre className="max-h-48 overflow-auto rounded-md border border-border/60 bg-background p-2 font-mono text-xs break-all whitespace-pre-wrap">
                        {delivery.responseBody || "—"}
                      </pre>
                    </div>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function DeliveryLogsSheet({ webhook, open, onOpenChange }: DeliveryLogsSheetProps) {
  const [deliveries, setDeliveries] = useState<WebhookDeliveryEntry[] | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadDeliveries = useCallback(async () => {
    if (!webhook) return;
    setIsLoading(true);
    setError(null);
    let res: Response | undefined;
    try {
      res = await fetch(`/api/orgs/${webhook.orgId}/webhooks/${webhook.id}/deliveries`);
      if (!res.ok) throw new Error(`Request failed with status ${res.status}`);
      const json = await res.json();
      setDeliveries(Array.isArray(json.deliveries) ? json.deliveries : []);
    } catch (err) {
      const message = await handleApiError(
        "Couldn't load delivery logs",
        res ?? err,
        "Unable to load delivery logs. Please try again."
      );
      setError(message);
    } finally {
      setIsLoading(false);
    }
  }, [webhook]);

  useEffect(() => {
    if (!open || !webhook) return;
    setDeliveries(null);
    setExpandedId(null);
    loadDeliveries();
  }, [open, webhook, loadDeliveries]);

  if (!webhook) return null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="w-full max-w-xl sm:max-w-xl p-6 overflow-y-auto"
        data-testid="delivery-logs-sheet"
      >
        <SheetHeader className="sr-only">
          <SheetTitle>Delivery logs for {webhook.url}</SheetTitle>
          <SheetDescription>Outbound HTTP call history for this webhook.</SheetDescription>
        </SheetHeader>
        <DeliveryLogsContent
          webhookUrl={webhook.url}
          deliveries={deliveries}
          isLoading={isLoading}
          error={error}
          expandedId={expandedId}
          onToggleExpand={(id) => setExpandedId((cur) => (cur === id ? null : id))}
          onRetry={loadDeliveries}
        />
      </SheetContent>
    </Sheet>
  );
}
