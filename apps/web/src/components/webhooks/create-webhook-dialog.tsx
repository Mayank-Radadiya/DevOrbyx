"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Webhook, AlertTriangle, Copy, Check, ShieldCheck } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Checkbox } from "@/components/ui/checkbox";
import { toastManager } from "@/components/ui/toast";
import {
  WEBHOOK_EVENT_TYPES,
  type SerializedSafeWebhook,
  type WebhookEventType,
} from "@/lib/validations/webhook";

export const createWebhookFormSchema = z.object({
  url: z
    .string({ required_error: "Webhook URL is required" })
    .trim()
    .min(1, "Webhook URL is required")
    .max(2048, "URL must be 2048 characters or fewer")
    .url("Enter a valid absolute http(s) URL"),
  events: z.array(z.string()).min(1, "Subscribe to at least one event type"),
});

export type CreateWebhookFormData = z.infer<typeof createWebhookFormSchema>;

export interface CreateWebhookDialogProps {
  orgId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (webhook: SerializedSafeWebhook) => void;
}

/**
 * Standalone Create Webhook Form component for direct rendering and testing.
 */
export function CreateWebhookForm({
  onSubmit,
  onCancel,
  errorMessage,
  isSubmitting = false,
}: {
  onSubmit: (data: CreateWebhookFormData) => Promise<void> | void;
  onCancel: () => void;
  errorMessage?: string | null;
  isSubmitting?: boolean;
}) {
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    formState: { errors },
  } = useForm<CreateWebhookFormData>({
    resolver: zodResolver(createWebhookFormSchema),
    defaultValues: {
      url: "",
      events: [],
    },
  });

  const selectedEvents = watch("events") ?? [];

  const toggleEvent = (event: WebhookEventType, checked: boolean) => {
    const next = checked ? [...selectedEvents, event] : selectedEvents.filter((e) => e !== event);
    setValue("events", next, { shouldValidate: true });
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" data-testid="create-webhook-form">
      <DialogHeader className="pe-14">
        <DialogTitle className="flex items-center gap-2 text-foreground font-semibold">
          <Webhook className="size-5 text-primary" />
          <span>Add Outbound Webhook</span>
        </DialogTitle>
        <DialogDescription>
          DevOrbyx will POST a signed JSON payload to this endpoint whenever a subscribed event
          occurs.
        </DialogDescription>
      </DialogHeader>

      {errorMessage && (
        <Alert variant="destructive" data-testid="create-webhook-error">
          <AlertTriangle className="size-4 shrink-0" />
          <AlertTitle>Error</AlertTitle>
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-4 px-6">
        {/* Target URL */}
        <div className="space-y-2">
          <Label htmlFor="webhook-url" className="text-sm font-medium text-foreground">
            Payload URL{" "}
            <span aria-hidden="true" className="text-destructive">
              *
            </span>
          </Label>
          <Input
            id="webhook-url"
            type="url"
            placeholder="https://hooks.example.com/devorbyx"
            autoComplete="off"
            spellCheck={false}
            disabled={isSubmitting}
            aria-required="true"
            aria-invalid={Boolean(errors.url)}
            aria-describedby={errors.url ? "webhook-url-error" : undefined}
            data-testid="webhook-url-input"
            {...register("url")}
          />
          {errors.url && (
            <p id="webhook-url-error" className="text-xs font-medium text-destructive">
              {errors.url.message}
            </p>
          )}
        </div>

        {/* Subscribed Events */}
        <div className="space-y-2">
          <span id="webhook-event-group-label" className="text-sm font-medium text-foreground">
            Subscribed Events{" "}
            <span aria-hidden="true" className="text-destructive">
              *
            </span>
          </span>
          <div
            className="space-y-2.5 rounded-lg border border-border p-3"
            role="group"
            aria-labelledby="webhook-event-group-label"
          >
            {WEBHOOK_EVENT_TYPES.map((event) => (
              <Checkbox
                key={event}
                id={`webhook-event-checkbox-${event}`}
                label={event}
                checked={selectedEvents.includes(event)}
                onCheckedChange={(checked) => toggleEvent(event, checked)}
                disabled={isSubmitting}
                aria-label={`Subscribe to ${event}`}
                aria-describedby={errors.events ? "webhook-events-error" : undefined}
              />
            ))}
          </div>
          {errors.events && (
            <p id="webhook-events-error" className="text-xs font-medium text-destructive">
              {errors.events.message}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Only public https endpoints are allowed. Requests are signed with an HMAC-SHA256
            signature header.
          </p>
        </div>
      </div>

      <DialogFooter className="gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={isSubmitting}
          onClick={onCancel}
          data-testid="cancel-create-webhook-button"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          loading={isSubmitting}
          disabled={isSubmitting}
          data-testid="submit-create-webhook-button"
          className="gap-1.5"
        >
          <Webhook className="size-3.5" />
          <span>Create Webhook</span>
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * Standalone one-time signing-secret display component.
 *
 * Governance: the secret lives only in the parent dialog's local state for the
 * lifetime of this step — it is never persisted client-side and the backend
 * never returns it again after creation.
 */
export function WebhookSecretDisplay({ secret, onDone }: { secret: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!secret) return;

    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(secret);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = secret;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }

      setCopied(true);
      toastManager.add({
        title: "Copied to Clipboard",
        description: "Signing secret copied to clipboard.",
        type: "success",
      });

      setTimeout(() => {
        setCopied(false);
      }, 2500);
    } catch {
      toastManager.add({
        title: "Copy Failed",
        description: "Could not automatically copy to clipboard. Please select and copy manually.",
        type: "error",
      });
    }
  };

  return (
    <div className="space-y-5" data-testid="webhook-secret-display-container">
      <DialogHeader className="pe-14">
        <DialogTitle className="flex items-center gap-2 text-foreground font-semibold">
          <ShieldCheck className="size-5 text-success" />
          <span>Webhook Created</span>
        </DialogTitle>
        <DialogDescription>Store the signing secret somewhere safe.</DialogDescription>
      </DialogHeader>

      <Alert variant="destructive" data-testid="webhook-secret-warning">
        <AlertTriangle className="size-4 shrink-0" />
        <AlertDescription className="font-medium">
          Make sure to copy your signing secret now. You won&apos;t be able to see it again!
        </AlertDescription>
      </Alert>

      <div className="space-y-2 px-6">
        <p className="text-sm font-medium text-foreground">Signing secret</p>
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3"
          data-testid="webhook-secret-box"
        >
          <pre
            className="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere py-1 font-mono text-xs font-medium text-foreground select-all"
            data-testid="raw-webhook-secret-value"
          >
            {secret}
          </pre>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleCopy}
            className="shrink-0 gap-1.5 font-medium"
            data-testid="copy-webhook-secret-button"
          >
            {copied ? (
              <>
                <Check className="size-3.5 text-success" />
                <span>Copied!</span>
              </>
            ) : (
              <>
                <Copy className="size-3.5" />
                <span>Copy</span>
              </>
            )}
          </Button>
        </div>
      </div>

      <DialogFooter>
        <Button
          type="button"
          onClick={onDone}
          className="w-full sm:w-auto"
          data-testid="close-webhook-secret-dialog-button"
        >
          I have copied my signing secret
        </Button>
      </DialogFooter>
    </div>
  );
}

/** Manages webhook creation and the existing one-time signing secret step. */
export function CreateWebhookDialog({
  orgId,
  open,
  onOpenChange,
  onCreated,
}: CreateWebhookDialogProps) {
  const [step, setStep] = useState<"form" | "success">("form");
  const [createdSecret, setCreatedSecret] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  /**
   * Complete memory/state cleansing when dialog is closed or dismissed.
   * Ensures the signing secret is strictly transient and never cached.
   */
  const handleCleanClose = () => {
    setCreatedSecret(null);
    setStep("form");
    setErrorMessage(null);
    setIsSubmitting(false);
    onOpenChange(false);
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      handleCleanClose();
    } else {
      onOpenChange(true);
    }
  };

  const handleSubmitForm = async (data: CreateWebhookFormData) => {
    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const response = await fetch(`/api/orgs/${orgId}/webhooks`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: data.url,
          events: data.events,
        }),
      });

      const json = (await response.json().catch(() => ({}))) as Partial<SerializedSafeWebhook> & {
        secret?: string;
        error?: string;
      };

      if (!response.ok || !json.secret || !json.id) {
        const errorText = json.error || "Failed to create webhook. Check the URL and try again.";
        setErrorMessage(errorText);
        toastManager.add({
          title: "Creation Failed",
          description: errorText,
          type: "error",
        });
        setIsSubmitting(false);
        return;
      }

      // Notify parent list with the safe metadata (never the secret)
      onCreated({
        id: json.id,
        orgId: json.orgId ?? orgId,
        url: json.url ?? data.url,
        events: json.events ?? data.events,
        isActive: json.isActive ?? true,
        createdAt: json.createdAt ?? new Date().toISOString(),
      });

      // Ephemeral secret storage for display step
      setCreatedSecret(json.secret);
      setStep("success");
      setIsSubmitting(false);

      toastManager.add({
        title: "Webhook Created",
        description: "Outbound webhook registered successfully.",
        type: "success",
      });
    } catch {
      const msg = "Network error connecting to webhook service. Please try again.";
      setErrorMessage(msg);
      toastManager.add({
        title: "Network Error",
        description: msg,
        type: "error",
      });
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        className="overflow-y-auto motion-reduce:transition-none sm:max-w-lg"
        data-testid="create-webhook-dialog-content"
      >
        {step === "form" ? (
          <CreateWebhookForm
            onSubmit={handleSubmitForm}
            onCancel={handleCleanClose}
            errorMessage={errorMessage}
            isSubmitting={isSubmitting}
          />
        ) : (
          createdSecret && <WebhookSecretDisplay secret={createdSecret} onDone={handleCleanClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}
