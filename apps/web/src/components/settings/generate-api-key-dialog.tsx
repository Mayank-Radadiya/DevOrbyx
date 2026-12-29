import { useRef, useState, type RefObject } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { AlertTriangle, KeyRound } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { toastManager } from "@/components/ui/toast";
import type { OrgApiKeyResponse } from "@/lib/validations/api-key";
import {
  EXPIRATION_OPTIONS,
  ORG_API_KEY_SCOPE_OPTIONS,
  generateApiKeyFormSchema,
  toExpiryDays,
  type GenerateApiKeyFormData,
} from "./api-key-form";
import { ApiKeySecretDisplay } from "./api-key-secret-display";

/** Validates and generates a key, displaying its secret until the dialog closes. */
export function GenerateApiKeyDialog({
  orgId,
  open,
  onOpenChange,
  triggerRef,
  onKeyCreated,
}: {
  orgId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onKeyCreated: (key: OrgApiKeyResponse) => void;
}) {
  const [step, setStep] = useState<"form" | "success">("form");
  const [rawKey, setRawKey] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const pendingGeneration = useRef<symbol | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors },
  } = useForm<z.input<typeof generateApiKeyFormSchema>, unknown, GenerateApiKeyFormData>({
    resolver: zodResolver(generateApiKeyFormSchema),
    defaultValues: {
      name: "",
      expires_in_days: "90",
      scopes: [],
    },
  });

  const selectedScopes = watch("scopes") ?? [];
  const expiresInDays = watch("expires_in_days");

  const handleCleanClose = () => {
    // A response that arrives after dismissal can update the list, but its secret is stale.
    pendingGeneration.current = null;
    setRawKey(null);
    setStep("form");
    setErrorMessage(null);
    setIsSubmitting(false);
    reset();
    onOpenChange(false);
  };

  const toggleScope = (scope: (typeof ORG_API_KEY_SCOPE_OPTIONS)[number]["value"]) => {
    const next = selectedScopes.includes(scope)
      ? selectedScopes.filter((s) => s !== scope)
      : [...selectedScopes, scope];
    setValue("scopes", next, { shouldValidate: true });
  };

  const handleSubmitForm = async (data: GenerateApiKeyFormData) => {
    const generation = Symbol();
    pendingGeneration.current = generation;
    setErrorMessage(null);
    setIsSubmitting(true);

    const payloadDays = toExpiryDays(data.expires_in_days);

    try {
      const response = await fetch(`/api/orgs/${orgId}/settings/api-keys`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: data.name,
          expires_in_days: payloadDays,
          scopes: data.scopes,
        }),
      });

      const json = (await response.json().catch(() => ({}))) as
        (OrgApiKeyResponse & { key?: string }) | { error?: string };

      if (!response.ok || !("key" in json) || !json.key) {
        const errorText =
          (json as { error?: string }).error || "Failed to generate API key. Please try again.";
        if (pendingGeneration.current === generation) setErrorMessage(errorText);
        toastManager.add({ title: "Generation Failed", description: errorText, type: "error" });
        return;
      }

      onKeyCreated({
        id: json.id,
        name: json.name,
        prefix: json.prefix,
        scopes: json.scopes ?? [],
        expiresAt: json.expiresAt ?? null,
        createdAt: json.createdAt,
      });

      if (pendingGeneration.current === generation) {
        setRawKey(json.key);
        setStep("success");
      }

      toastManager.add({
        title: "API Key Generated",
        description: `API key "${json.name}" generated successfully.`,
        type: "success",
      });
    } catch {
      const msg = "Network error connecting to the API key service. Please try again.";
      if (pendingGeneration.current === generation) setErrorMessage(msg);
      toastManager.add({ title: "Network Error", description: msg, type: "error" });
    } finally {
      if (pendingGeneration.current === generation) {
        pendingGeneration.current = null;
        setIsSubmitting(false);
      }
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && handleCleanClose()}>
      <DialogContent
        className="motion-reduce:transition-none sm:max-w-lg"
        finalFocus={triggerRef}
        data-testid="generate-api-key-dialog-content"
      >
        {step === "form" ? (
          <form
            onSubmit={handleSubmit(handleSubmitForm)}
            className="overflow-y-auto overscroll-contain"
          >
            <DialogHeader className="pr-12">
              <DialogTitle className="flex items-center gap-2 font-semibold text-foreground">
                <KeyRound aria-hidden="true" className="size-5 text-primary" />
                <span>Generate New API Key</span>
              </DialogTitle>
              <DialogDescription>
                Organization API keys are headless machine-to-machine credentials for the public
                REST API. They are not tied to your user account.
              </DialogDescription>
            </DialogHeader>

            {errorMessage && (
              <Alert
                variant="destructive"
                className="mx-6 w-auto"
                data-testid="generate-api-key-error"
              >
                <AlertTriangle aria-hidden="true" className="size-4 shrink-0" />
                <AlertTitle>API key could not be generated</AlertTitle>
                <AlertDescription>{errorMessage}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-4 px-6 pb-6">
              {/* Key Name */}
              <div className="space-y-2">
                <Label htmlFor="api-key-name" className="text-sm font-medium text-foreground">
                  Key Name <span className="text-destructive">*</span>
                </Label>
                <Input
                  id="api-key-name"
                  placeholder='e.g., "GitHub Actions CI Runner"'
                  autoComplete="off"
                  disabled={isSubmitting}
                  aria-required="true"
                  aria-invalid={Boolean(errors.name)}
                  aria-describedby={errors.name ? "api-key-name-error" : undefined}
                  data-testid="api-key-name-input"
                  {...register("name")}
                />
                {errors.name && (
                  <p id="api-key-name-error" className="text-xs font-medium text-destructive">
                    {errors.name.message}
                  </p>
                )}
              </div>

              {/* Expiration */}
              <div className="space-y-2">
                <p id="api-key-expiration-label" className="text-sm font-medium text-foreground">
                  Expiration
                </p>
                <Select
                  value={expiresInDays ?? "90"}
                  disabled={isSubmitting}
                  onValueChange={(val) =>
                    setValue("expires_in_days", val, { shouldValidate: true })
                  }
                >
                  <SelectTrigger
                    aria-labelledby="api-key-expiration-label"
                    data-testid="api-key-expiration-trigger"
                    aria-label="Select API key expiration"
                    className="w-full"
                  >
                    <SelectValue placeholder="Select expiration period" />
                  </SelectTrigger>
                  <SelectContent>
                    {EXPIRATION_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <fieldset
                className="min-w-0 space-y-2"
                aria-describedby={errors.scopes ? "api-key-scopes-error" : undefined}
              >
                <legend className="text-sm font-medium text-foreground">
                  Scopes{" "}
                  <span aria-hidden="true" className="text-danger">
                    *
                  </span>
                </legend>
                <div className="space-y-3 rounded-[var(--radius-panel)] border border-border bg-surface p-3">
                  {ORG_API_KEY_SCOPE_OPTIONS.map((scope) => (
                    <div key={scope.value} data-testid={`api-key-scope-option-${scope.value}`}>
                      <Checkbox
                        checked={selectedScopes.includes(scope.value)}
                        onCheckedChange={() => toggleScope(scope.value)}
                        disabled={isSubmitting}
                        label={scope.label}
                        aria-describedby={`api-key-scope-description-${scope.value}`}
                        data-testid={`api-key-scope-checkbox-${scope.value}`}
                      />
                      <p
                        id={`api-key-scope-description-${scope.value}`}
                        className="pl-8 text-xs text-muted-foreground"
                      >
                        {scope.description}
                      </p>
                    </div>
                  ))}
                </div>
                {errors.scopes && (
                  <p id="api-key-scopes-error" className="text-xs font-medium text-danger">
                    {errors.scopes.message as string}
                  </p>
                )}
              </fieldset>
            </div>

            <DialogFooter className="gap-2 sm:gap-0">
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={handleCleanClose}
                data-testid="cancel-generate-api-key-button"
              >
                Cancel
              </Button>
              <Button
                type="submit"
                loading={isSubmitting}
                disabled={isSubmitting}
                data-testid="submit-generate-api-key-button"
                className="gap-1.5"
              >
                <KeyRound aria-hidden="true" className="size-3.5" />
                <span>Generate Key</span>
              </Button>
            </DialogFooter>
          </form>
        ) : (
          rawKey && <ApiKeySecretDisplay rawKey={rawKey} onDone={handleCleanClose} />
        )}
      </DialogContent>
    </Dialog>
  );
}
