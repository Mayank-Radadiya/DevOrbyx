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
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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

/** Renders labeled SIEM configuration fields and validation feedback. */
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
      <DialogHeader className="pe-14">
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
        <div className="px-6">
          <Alert variant="destructive" data-testid="destination-form-error">
            <AlertDescription>{errorMessage}</AlertDescription>
          </Alert>
        </div>
      )}

      <div className="space-y-4 px-6">
        <div>
          <Label
            htmlFor="destination-provider-select"
            className="mb-1.5 block text-sm font-medium text-foreground"
          >
            SIEM Platform / Provider
          </Label>
          <select
            id="destination-provider-select"
            value={provider}
            onChange={(e) => onProviderChange(e.target.value as AuditDestinationProvider)}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            aria-describedby="destination-provider-description"
            data-testid="destination-provider-select"
          >
            {AUDIT_DESTINATION_PROVIDERS.map((p) => (
              <option key={p} value={p}>
                {PROVIDER_METADATA[p].label}
              </option>
            ))}
          </select>
          <p id="destination-provider-description" className="mt-1.5 text-sm text-muted-foreground">
            {PROVIDER_METADATA[provider].description}
          </p>
        </div>

        <div>
          <Label
            htmlFor="destination-url-input"
            className="mb-1.5 block text-sm font-medium text-foreground"
          >
            Ingest Endpoint URL
          </Label>
          <Input
            id="destination-url-input"
            type="url"
            required
            value={endpointUrl}
            onChange={(e) => onEndpointUrlChange(e.target.value)}
            placeholder={PROVIDER_METADATA[provider].placeholder}
            className="font-mono"
            data-testid="destination-url-input"
          />
        </div>

        <div>
          <Label
            htmlFor="destination-token-input"
            className="mb-1.5 block text-sm font-medium text-foreground"
          >
            {PROVIDER_METADATA[provider].tokenLabel}
          </Label>
          <div className="relative">
            <Input
              id="destination-token-input"
              type="password"
              required
              value={authToken}
              onChange={(e) => onAuthTokenChange(e.target.value)}
              placeholder="Paste API key or bearer token..."
              className="font-mono"
              aria-describedby="destination-token-description"
              data-testid="destination-token-input"
            />
          </div>
          <div
            id="destination-token-description"
            className="mt-1.5 flex items-center gap-1.5 text-sm text-muted-foreground"
          >
            <Lock aria-hidden="true" className="size-4 shrink-0" />
            <span>Encrypted at rest with AES-256-GCM. Masked upon saving.</span>
          </div>
        </div>
      </div>

      <DialogFooter className="gap-2 pt-2">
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

/** Handles the existing create destination flow in a focus-managed dialog. */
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
      <DialogContent
        className="overflow-y-auto motion-reduce:transition-none sm:max-w-md"
        data-testid="create-audit-destination-dialog"
      >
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
