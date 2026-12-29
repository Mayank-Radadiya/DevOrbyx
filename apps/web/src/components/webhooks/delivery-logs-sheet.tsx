"use client";

import { useCallback, useEffect, useState } from "react";
import { Webhook, CheckCircle2, XCircle, ChevronDown } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { EmptyState } from "@/components/ui/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatSettingsTimestamp } from "@/components/settings/settings-timestamp";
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
      <div className="space-y-1 border-b border-border pb-4">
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
          Delivery attempts appear newest first. Expand a row to inspect its payload and response.
        </p>
      </div>

      {error ? (
        <div className="space-y-3">
          <Alert variant="destructive" className="wrap-anywhere">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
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
        <div role="status" className="space-y-2">
          <span className="sr-only">Loading delivery history…</span>
          {Array.from({ length: 3 }, (_, index) => (
            <div key={index} aria-hidden="true" className="rounded-lg border border-border p-3">
              <Skeleton className="h-9 w-full motion-reduce:animate-none" />
            </div>
          ))}
        </div>
      ) : !deliveries || deliveries.length === 0 ? (
        <EmptyState
          title="No deliveries recorded yet."
          heading="h3"
          description="Attempts will appear here after a subscribed event fires."
        />
      ) : (
        <ul className="flex flex-col gap-2" data-testid="delivery-logs-list">
          {deliveries.map((delivery) => {
            const isExpanded = expandedId === delivery.id;
            return (
              <li
                key={delivery.id}
                className="overflow-hidden rounded-lg border border-border bg-background"
                data-testid={`delivery-row-${delivery.id}`}
              >
                <button
                  type="button"
                  onClick={() => onToggleExpand?.(delivery.id)}
                  aria-expanded={isExpanded}
                  aria-controls={isExpanded ? `delivery-detail-${delivery.id}` : undefined}
                  className="flex w-full items-center justify-between gap-3 p-3 text-left hover:bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                  data-testid={`delivery-toggle-${delivery.id}`}
                >
                  <span className="flex min-w-0 flex-col gap-1">
                    <Badge variant="secondary" className="w-fit font-mono text-[11px] font-normal">
                      {delivery.eventType}
                    </Badge>
                    <span className="whitespace-nowrap text-muted-foreground text-xs tabular-nums">
                      {formatSettingsTimestamp(delivery.createdAt)}
                    </span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    {delivery.success ? (
                      <Badge
                        variant="success"
                        className="tabular-nums"
                        data-testid={`delivery-status-${delivery.id}`}
                      >
                        <CheckCircle2 aria-hidden="true" className="size-3" />
                        <span className="sr-only">Succeeded</span>
                        {delivery.statusCode ?? "OK"}
                      </Badge>
                    ) : (
                      <Badge
                        variant="error"
                        className="tabular-nums"
                        data-testid={`delivery-status-${delivery.id}`}
                      >
                        <XCircle aria-hidden="true" className="size-3" />
                        <span className="sr-only">Failed</span>
                        {delivery.statusCode ?? "Failed"}
                      </Badge>
                    )}
                    <ChevronDown
                      aria-hidden="true"
                      className={`size-4 text-muted-foreground motion-safe:transition-transform motion-safe:duration-(--duration-press) ${isExpanded ? "rotate-180" : ""}`}
                    />
                  </span>
                </button>

                {isExpanded && (
                  <div
                    id={`delivery-detail-${delivery.id}`}
                    className="space-y-3 border-t border-border bg-surface p-3"
                    data-testid={`delivery-detail-${delivery.id}`}
                  >
                    <div className="space-y-1">
                      <span className="text-xs font-medium text-muted-foreground">Payload</span>
                      <pre className="max-h-48 overflow-auto rounded-md border border-border bg-background p-2 font-mono text-xs break-all whitespace-pre-wrap">
                        {JSON.stringify(delivery.payload ?? null, null, 2)}
                      </pre>
                    </div>
                    <div className="space-y-1">
                      <span className="text-xs font-medium text-muted-foreground">
                        Response body
                      </span>
                      <pre className="max-h-48 overflow-auto rounded-md border border-border bg-background p-2 font-mono text-xs break-all whitespace-pre-wrap">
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

/** Presents the existing delivery history and retry action in a sheet. */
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
        className="w-full max-w-xl overflow-y-auto p-4 sm:max-w-xl sm:p-6"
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
