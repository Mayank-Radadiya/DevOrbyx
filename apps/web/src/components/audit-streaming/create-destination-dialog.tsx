"use client";

import { useState } from "react";
import { Shield, Plus, Lock } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { toastManager } from "@/components/ui/toast";
import {
  AUDIT_DESTINATION_PROVIDERS,
  type AuditDestinationProvider,
  type SerializedSafeAuditDestination,
} from "@/lib/validations/audit-destination";

export const PROVIDER_METADATA: Record<
  AuditDestinationProvider,
  { label: string; placeholder: string; description: string; tokenLabel: string }
> = {
  datadog: {
    label: "Datadog Logs API",
    placeholder: "https://http-intake.logs.datadoghq.com/api/v2/logs",
    description:
      "Delivers logs formatted for Datadog log management with custom ddtags and source metadata.",
    tokenLabel: "Datadog API Key (DD-API-KEY)",
  },
  splunk: {
    label: "Splunk HEC",
    placeholder: "https://splunk-hec.example.com:8088/services/collector/event",
    description:
      "Sends structured JSON events to Splunk HTTP Event Collector with sourcetype and timestamp.",
    tokenLabel: "Splunk HEC Token",
  },
  custom_webhook: {
    label: "Custom HTTPS Webhook",
    placeholder: "https://siem.corp.internal/api/v1/audit-events",
    description: "Standard JSON webhook payload with Bearer token authentication.",
    tokenLabel: "Authorization Bearer Token / API Key",
  },
};

export interface CreateDestinationFormProps {
  provider: AuditDestinationProvider;
  onProviderChange: (provider: AuditDestinationProvider) => void;
  endpointUrl: string;
  onEndpointUrlChange: (url: string) => void;
  authToken: string;
  onAuthTokenChange: (token: string) => void;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
  isLoading?: boolean;
  errorMessage?: string | null;
}

export function CreateDestinationForm({
  provider,
  onProviderChange,
  endpointUrl,
  onEndpointUrlChange,
  authToken,
  onAuthTokenChange,
  onSubmit,
  onCancel,
  isLoading = false,
  errorMessage = null,
}: CreateDestinationFormProps) {
  return (
    <form onSubmit={onSubmit} className="space-y-4" data-testid="create-destination-form">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2">
          <Shield className="size-5 text-primary" />
          <span>Add SIEM Streaming Destination</span>
        </DialogTitle>
        <DialogDescription>
          Forward real-time organization audit logs to an external SIEM endpoint. Credentials are
          encrypted at rest using AES-256-GCM.
        </DialogDescription>
      </DialogHeader>

      {errorMessage && (
        <div
          className="rounded-md bg-destructive/10 p-3 text-sm text-destructive font-medium"
          data-testid="destination-form-error"
        >
          {errorMessage}
        </div>
      )}

      <div className="space-y-3">
        <div>
          <label
            htmlFor="destination-provider-select"
            className="block text-xs font-semibold text-foreground mb-1.5"
          >
            SIEM Platform / Provider
          </label>
          <select
            id="destination-provider-select"
            value={provider}
            onChange={(e) => onProviderChange(e.target.value as AuditDestinationProvider)}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
            data-testid="destination-provider-select"
          >
            {AUDIT_DESTINATION_PROVIDERS.map((p) => (
              <option key={p} value={p}>
                {PROVIDER_METADATA[p].label}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-muted-foreground">
            {PROVIDER_METADATA[provider].description}
          </p>
        </div>

        <div>
          <label
            htmlFor="destination-url-input"
            className="block text-xs font-semibold text-foreground mb-1.5"
          >
            Ingest Endpoint URL
          </label>
          <input
            id="destination-url-input"
            type="url"
            required
            value={endpointUrl}
            onChange={(e) => onEndpointUrlChange(e.target.value)}
            placeholder={PROVIDER_METADATA[provider].placeholder}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary font-mono text-xs"
            data-testid="destination-url-input"
          />
        </div>

        <div>
          <label
            htmlFor="destination-token-input"
            className="block text-xs font-semibold text-foreground mb-1.5"
          >
            {PROVIDER_METADATA[provider].tokenLabel}
          </label>
          <div className="relative">
            <input
              id="destination-token-input"
              type="password"
              required
              value={authToken}
              onChange={(e) => onAuthTokenChange(e.target.value)}
              placeholder="Paste API key or bearer token..."
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary font-mono text-xs"
              data-testid="destination-token-input"
            />
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Lock className="size-3 text-emerald-500 shrink-0" />
            <span>Encrypted at rest with AES-256-GCM. Masked upon saving.</span>
          </div>
        </div>
      </div>

      <DialogFooter className="gap-2 sm:gap-0 pt-2">
        <Button
          type="button"
          variant="outline"
          onClick={onCancel}
          disabled={isLoading}
          data-testid="cancel-destination-button"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          loading={isLoading}
          disabled={isLoading}
          data-testid="save-destination-button"
          className="gap-1.5"
        >
          <Plus className="size-3.5" />
          <span>Save Destination</span>
        </Button>
      </DialogFooter>
    </form>
  );
}

interface CreateDestinationDialogProps {
  orgId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (destination: SerializedSafeAuditDestination) => void;
}

export function CreateDestinationDialog({
  orgId,
  open,
  onOpenChange,
  onCreated,
}: CreateDestinationDialogProps) {
  const [provider, setProvider] = useState<AuditDestinationProvider>("datadog");
  const [endpointUrl, setEndpointUrl] = useState("");
  const [authToken, setAuthToken] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const resetForm = () => {
    setProvider("datadog");
    setEndpointUrl("");
    setAuthToken("");
    setError(null);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      resetForm();
    }
    onOpenChange(nextOpen);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!endpointUrl.trim()) {
      setError("Please enter a valid SIEM endpoint URL.");
      return;
    }

    if (!authToken.trim()) {
      setError("Please provide an authentication token or API key.");
      return;
    }

    setIsLoading(true);

    try {
      const res = await fetch(`/api/orgs/${orgId}/audit-destinations`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          endpointUrl: endpointUrl.trim(),
          authToken: authToken.trim(),
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || data.details || "Failed to create audit destination");
      }

      toastManager.add({
        title: "SIEM Destination Added",
        description: `Successfully configured audit streaming to ${PROVIDER_METADATA[provider].label}.`,
        type: "success",
      });

      onCreated(data);
      handleOpenChange(false);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "Failed to add SIEM destination";
      setError(message);
      toastManager.add({
        title: "Configuration Error",
        description: message,
        type: "error",
      });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="max-w-md" data-testid="create-audit-destination-dialog">
        <CreateDestinationForm
          provider={provider}
          onProviderChange={setProvider}
          endpointUrl={endpointUrl}
          onEndpointUrlChange={setEndpointUrl}
          authToken={authToken}
          onAuthTokenChange={setAuthToken}
          onSubmit={handleSubmit}
          onCancel={() => handleOpenChange(false)}
          isLoading={isLoading}
          errorMessage={error}
        />
      </DialogContent>
    </Dialog>
  );
}
