"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Key, AlertTriangle, Copy, Check, ShieldCheck } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { toastManager } from "@/components/ui/toast";
import type {
  GeneratedPersonalAccessTokenResponse,
  PersonalAccessTokenResponse,
} from "@/lib/validations/token";

export const EXPIRATION_OPTIONS = [
  { label: "7 days", value: "7" },
  { label: "30 days (default)", value: "30" },
  { label: "90 days", value: "90" },
  { label: "No Expiration", value: "none" },
] as const;

export type ExpirationOptionValue = (typeof EXPIRATION_OPTIONS)[number]["value"];

export const generateTokenFormSchema = z.object({
  name: z
    .string({ required_error: "Token name is required" })
    .trim()
    .min(1, "Token name is required")
    .max(255, "Token name must not exceed 255 characters"),
  expires_in_days: z.string().default("30"),
});

export type GenerateTokenFormData = z.infer<typeof generateTokenFormSchema>;

export interface GenerateTokenDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onTokenCreated: (token: PersonalAccessTokenResponse) => void;
}

export function TokenExpirationSelect({
  value,
  onValueChange,
  disabled = false,
}: {
  value: string;
  onValueChange: (val: string) => void;
  disabled?: boolean;
}) {
  return (
    <Select value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectTrigger
        data-testid="token-expiration-trigger"
        aria-label="Select token expiration"
        className="w-full"
      >
        <SelectValue placeholder="Select expiration period" />
      </SelectTrigger>
      <SelectContent>
        {EXPIRATION_OPTIONS.map((opt) => (
          <SelectItem
            key={opt.value}
            value={opt.value}
            data-testid={`token-expiration-option-${opt.value}`}
          >
            {opt.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Standalone Generate Token Form component for direct rendering and testing.
 */
export function GenerateTokenForm({
  onSubmit,
  onCancel,
  errorMessage,
  isSubmitting = false,
}: {
  onSubmit: (data: GenerateTokenFormData) => Promise<void> | void;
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
  } = useForm<z.input<typeof generateTokenFormSchema>, unknown, GenerateTokenFormData>({
    resolver: zodResolver(generateTokenFormSchema),
    defaultValues: {
      name: "",
      expires_in_days: "30",
    },
  });

  const expiresInDays = watch("expires_in_days");

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-4" data-testid="generate-token-form">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 text-foreground font-semibold">
          <Key className="size-5 text-primary" />
          <span>Generate New Token</span>
        </DialogTitle>
        <DialogDescription>
          Personal access tokens function like API keys and grant access to the DevOrbyx API and
          CLI.
        </DialogDescription>
      </DialogHeader>

      {errorMessage && (
        <Alert variant="destructive" data-testid="generate-token-error">
          <AlertTriangle className="size-4 shrink-0" />
          <AlertTitle>Error</AlertTitle>
          <AlertDescription>{errorMessage}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-4 py-2">
        {/* Token Name */}
        <div className="space-y-2">
          <Label htmlFor="token-name" className="text-sm font-medium text-foreground">
            Token Name <span className="text-destructive">*</span>
          </Label>
          <Input
            id="token-name"
            placeholder="e.g., GitHub Actions CI, Local Mac CLI"
            autoComplete="off"
            disabled={isSubmitting}
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? "token-name-error" : undefined}
            data-testid="token-name-input"
            {...register("name")}
          />
          {errors.name && (
            <p id="token-name-error" className="text-xs font-medium text-destructive">
              {errors.name.message}
            </p>
          )}
        </div>

        {/* Expiration Dropdown */}
        <div className="space-y-2">
          <Label htmlFor="token-expiration" className="text-sm font-medium text-foreground">
            Expiration
          </Label>
          <TokenExpirationSelect
            value={expiresInDays ?? "30"}
            disabled={isSubmitting}
            onValueChange={(val) => setValue("expires_in_days", val, { shouldValidate: true })}
          />
          <p className="text-[11px] text-muted-foreground">
            Recommended: Set an expiration date to limit token longevity.
          </p>
        </div>
      </div>

      <DialogFooter className="gap-2 sm:gap-0">
        <Button
          type="button"
          variant="outline"
          disabled={isSubmitting}
          onClick={onCancel}
          data-testid="cancel-generate-token-button"
        >
          Cancel
        </Button>
        <Button
          type="submit"
          loading={isSubmitting}
          disabled={isSubmitting}
          data-testid="submit-generate-token-button"
          className="gap-1.5"
        >
          <Key className="size-3.5" />
          <span>Generate Token</span>
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * Standalone Post-Generation Secret Display component.
 */
export function TokenSecretDisplay({ rawToken, onDone }: { rawToken: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!rawToken) return;

    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(rawToken);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = rawToken;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }

      setCopied(true);
      toastManager.add({
        title: "Copied to Clipboard",
        description: "Personal access token copied to clipboard.",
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
    <div className="space-y-5" data-testid="token-secret-display-container">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 text-foreground font-semibold">
          <ShieldCheck className="size-5 text-emerald-500" />
          <span>Token Generated</span>
        </DialogTitle>
        <DialogDescription>Your new personal access token has been generated.</DialogDescription>
      </DialogHeader>

      {/* Crucial Security Warning */}
      <Alert
        variant="destructive"
        className="border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300"
        data-testid="token-secret-warning"
      >
        <AlertTriangle className="size-4 shrink-0 text-red-600 dark:text-red-400" />
        <AlertDescription className="font-bold text-xs sm:text-sm leading-snug">
          Make sure to copy your personal access token now. You won&apos;t be able to see it again!
        </AlertDescription>
      </Alert>

      {/* Heavily Styled Secret Container */}
      <div className="space-y-2">
        <Label className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
          Raw Token Secret
        </Label>
        <div
          className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-muted/60 p-3 shadow-inner"
          data-testid="token-secret-box"
        >
          <pre
            className="flex-1 overflow-x-auto font-mono text-xs font-semibold text-foreground select-all py-1"
            data-testid="raw-token-value"
          >
            {rawToken}
          </pre>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleCopy}
            className="shrink-0 gap-1.5 font-medium shadow-xs"
            data-testid="copy-token-button"
          >
            {copied ? (
              <>
                <Check className="size-3.5 text-emerald-600 dark:text-emerald-400" />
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
          data-testid="close-token-secret-dialog-button"
        >
          I have copied my token
        </Button>
      </DialogFooter>
    </div>
  );
}

export function GenerateTokenDialog({
  open,
  onOpenChange,
  onTokenCreated,
}: GenerateTokenDialogProps) {
  const [step, setStep] = useState<"form" | "success">("form");
  const [rawToken, setRawToken] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  /**
   * Complete memory/state cleansing when dialog is closed or dismissed.
   * Ensures raw token is strictly transient and never stored or cached.
   */
  const handleCleanClose = () => {
    setRawToken(null);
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

  const handleSubmitForm = async (data: GenerateTokenFormData) => {
    setErrorMessage(null);
    setIsSubmitting(true);

    const payloadDays =
      data.expires_in_days === "none" ? null : Number.parseInt(data.expires_in_days, 10);

    try {
      const response = await fetch("/api/user/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: data.name,
          expires_in_days: payloadDays,
        }),
      });

      const json = (await response.json().catch(() => ({}))) as
        GeneratedPersonalAccessTokenResponse | { error?: string };

      if (!response.ok || !("token" in json)) {
        const errorText =
          (json as { error?: string })?.error ||
          "Failed to generate personal access token. Please try again.";
        setErrorMessage(errorText);
        toastManager.add({
          title: "Generation Failed",
          description: errorText,
          type: "error",
        });
        setIsSubmitting(false);
        return;
      }

      // Notify parent list of new token metadata
      onTokenCreated({
        id: json.id,
        name: json.name,
        prefix: json.prefix,
        expiresAt: json.expiresAt,
        createdAt: json.createdAt,
      });

      // Ephemeral secret storage for display step
      setRawToken(json.token);
      setStep("success");
      setIsSubmitting(false);

      toastManager.add({
        title: "Token Generated",
        description: `Personal access token "${json.name}" generated successfully.`,
        type: "success",
      });
    } catch {
      const msg = "Network error connecting to token service. Please try again.";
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
      <DialogContent className="sm:max-w-lg" data-testid="generate-token-dialog-content">
        {step === "form" ? (
          <GenerateTokenForm
            onSubmit={handleSubmitForm}
            onCancel={handleCleanClose}
            errorMessage={errorMessage}
            isSubmitting={isSubmitting}
          />
        ) : (
          rawToken && <TokenSecretDisplay rawToken={rawToken} onDone={handleCleanClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}
