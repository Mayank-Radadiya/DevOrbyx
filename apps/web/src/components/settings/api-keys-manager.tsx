"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { AlertTriangle, Check, Copy, KeyRound, Plus, ShieldCheck, Trash2 } from "lucide-react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { toastManager } from "@/components/ui/toast";
import { cn } from "@/lib/utils";
import type { OrgApiKeyResponse } from "@/lib/validations/api-key";

const ORG_API_KEY_SCOPE_OPTIONS = [
  { value: "read:repos", label: "read:repos", description: "List synchronized repositories." },
  {
    value: "write:repos",
    label: "write:repos",
    description: "Trigger repository analysis/sync runs.",
  },
  {
    value: "read:guardrails",
    label: "read:guardrails",
    description: "Fetch active guardrail violations.",
  },
] as const;

const EXPIRATION_OPTIONS = [
  { label: "30 days", value: "30" },
  { label: "60 days", value: "60" },
  { label: "90 days", value: "90" },
  { label: "No Expiration", value: "none" },
] as const;

export const generateApiKeyFormSchema = z.object({
  name: z
    .string({ required_error: "API key name is required" })
    .trim()
    .min(1, "API key name is required")
    .max(255, "API key name must not exceed 255 characters"),
  expires_in_days: z.string().default("90"),
  scopes: z
    .array(z.enum(["read:repos", "write:repos", "read:guardrails"]))
    .min(1, "Select at least one scope"),
});

export type GenerateApiKeyFormData = z.infer<typeof generateApiKeyFormSchema>;

export function formatDate(date: Date | string | null | undefined): string {
  if (!date) return "";
  const d = typeof date === "string" ? new Date(date) : date;
  if (isNaN(d.getTime())) return "";

  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function isKeyExpired(expiresAt: Date | string | null | undefined): boolean {
  if (!expiresAt) return false;
  const d = typeof expiresAt === "string" ? new Date(expiresAt) : expiresAt;
  if (isNaN(d.getTime())) return false;
  return d.getTime() < Date.now();
}

export interface ApiKeysManagerProps {
  orgId: string;
  initialKeys?: OrgApiKeyResponse[];
}

export function ApiKeysManager({ orgId, initialKeys = [] }: ApiKeysManagerProps) {
  const [keys, setKeys] = useState<OrgApiKeyResponse[]>(initialKeys);
  const [generateDialogOpen, setGenerateDialogOpen] = useState(false);
  const [keyToRevoke, setKeyToRevoke] = useState<OrgApiKeyResponse | null>(null);

  const handleKeyCreated = (newKey: OrgApiKeyResponse) => {
    setKeys((prev) => [newKey, ...prev]);
  };

  const handleRevoke = async () => {
    if (!keyToRevoke) return;

    try {
      const response = await fetch(`/api/orgs/${orgId}/settings/api-keys/${keyToRevoke.id}`, {
        method: "DELETE",
      });

      if (!response.ok) {
        const json = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error || "Failed to revoke API key");
      }

      setKeys((prev) => prev.filter((k) => k.id !== keyToRevoke.id));
      toastManager.add({
        title: "API Key Revoked",
        description: `API key "${keyToRevoke.name}" was revoked successfully.`,
        type: "success",
      });
    } catch (error) {
      toastManager.add({
        title: "Revocation Failed",
        description: error instanceof Error ? error.message : "An unexpected error occurred.",
        type: "error",
      });
    } finally {
      setKeyToRevoke(null);
    }
  };

  return (
    <div className="space-y-4" data-testid="api-keys-manager-container">
      <div className="flex items-center justify-between gap-4">
        <p className="text-xs text-muted-foreground sm:text-sm">
          Keys authenticate with <code className="font-mono">Authorization: Bearer do_org_…</code>
        </p>
        <Button
          type="button"
          onClick={() => setGenerateDialogOpen(true)}
          data-testid="generate-api-key-trigger"
          className="gap-1.5 font-medium shadow-xs"
        >
          <Plus className="size-4" />
          <span>Generate New Key</span>
        </Button>
      </div>

      {keys.length === 0 ? (
        <div
          className="flex flex-col items-center justify-center p-8 text-center"
          data-testid="empty-api-key-state"
        >
          <div className="mb-3.5 flex size-12 items-center justify-center rounded-full bg-primary/10 text-primary ring-1 ring-primary/20">
            <KeyRound className="size-6" />
          </div>
          <h3 className="text-base font-semibold text-foreground">No organization API keys</h3>
          <p className="mt-1 mb-5 max-w-sm text-sm text-muted-foreground">
            Create a scoped key to connect CI/CD pipelines and automation to the DevOrbit public
            API.
          </p>
        </div>
      ) : (
        <Table data-testid="api-keys-table">
          <TableHeader>
            <TableRow className="border-border/60 hover:bg-transparent">
              <TableHead className="w-[24%] font-semibold text-xs text-muted-foreground">
                Name
              </TableHead>
              <TableHead className="w-[16%] font-semibold text-xs text-muted-foreground">
                Key
              </TableHead>
              <TableHead className="w-[22%] font-semibold text-xs text-muted-foreground">
                Scopes
              </TableHead>
              <TableHead className="w-[12%] font-semibold text-xs text-muted-foreground">
                Created
              </TableHead>
              <TableHead className="w-[12%] font-semibold text-xs text-muted-foreground">
                Last Used
              </TableHead>
              <TableHead className="w-[14%] text-right font-semibold text-xs text-muted-foreground">
                Actions
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody data-testid="api-keys-table-body">
            {keys.map((key) => {
              const expired = isKeyExpired(key.expiresAt);

              return (
                <TableRow
                  key={key.id}
                  data-testid={`api-key-row-${key.id}`}
                  className={cn(
                    "border-border/60 transition-colors",
                    expired && "bg-muted/20 opacity-60"
                  )}
                >
                  {/* Name */}
                  <TableCell className="py-3.5 font-medium text-foreground">
                    <div className="flex items-center gap-2">
                      <KeyRound className="size-4 shrink-0 text-muted-foreground" />
                      <span className="max-w-[180px] truncate" title={key.name}>
                        {key.name}
                      </span>
                    </div>
                  </TableCell>

                  {/* Prefix */}
                  <TableCell className="py-3.5">
                    <code
                      className="select-all rounded-md border border-border/80 bg-muted/60 px-2 py-0.5 font-mono text-[11px] text-muted-foreground"
                      data-testid={`api-key-prefix-${key.id}`}
                    >
                      {key.prefix}…
                    </code>
                  </TableCell>

                  {/* Scopes */}
                  <TableCell className="py-3.5">
                    <div className="flex flex-wrap gap-1">
                      {(key.scopes ?? []).map((scope) => (
                        <Badge
                          key={scope}
                          variant="secondary"
                          className="px-1.5 py-0 font-mono text-[10px]"
                        >
                          {scope}
                        </Badge>
                      ))}
                    </div>
                  </TableCell>

                  {/* Created */}
                  <TableCell className="py-3.5 text-xs text-muted-foreground">
                    {formatDate(key.createdAt)}
                  </TableCell>

                  {/* Last Used */}
                  <TableCell className="py-3.5 text-xs">
                    {key.lastUsedAt ? (
                      <span className="text-muted-foreground">{formatDate(key.lastUsedAt)}</span>
                    ) : (
                      <span className="italic text-muted-foreground/80">Never used</span>
                    )}
                  </TableCell>

                  {/* Expires + Actions */}
                  <TableCell className="py-3.5 text-right">
                    <div className="flex items-center justify-end gap-2">
                      {expired ? (
                        <Badge
                          variant="destructive"
                          className="gap-1 px-2 py-0.5 text-[11px] font-medium"
                        >
                          <AlertTriangle className="size-3" />
                          <span>Expired</span>
                        </Badge>
                      ) : (
                        <span className="text-xs text-muted-foreground">
                          {key.expiresAt ? `Exp. ${formatDate(key.expiresAt)}` : "Never expires"}
                        </span>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => setKeyToRevoke(key)}
                        data-testid={`revoke-api-key-button-${key.id}`}
                        className="h-8 gap-1.5 px-2.5 text-xs text-destructive transition-colors hover:bg-destructive/10 hover:text-destructive"
                      >
                        <Trash2 className="size-3.5" />
                        <span>Revoke</span>
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      )}

      {/* Generate API Key Dialog */}
      <GenerateApiKeyDialog
        orgId={orgId}
        open={generateDialogOpen}
        onOpenChange={setGenerateDialogOpen}
        onKeyCreated={handleKeyCreated}
      />

      {/* Revoke Confirmation */}
      <Dialog open={Boolean(keyToRevoke)} onOpenChange={(open) => !open && setKeyToRevoke(null)}>
        <DialogContent className="sm:max-w-md" data-testid="revoke-api-key-dialog-content">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 font-semibold text-destructive">
              <AlertTriangle className="text-destructive size-5" />
              <span>Revoke API Key</span>
            </DialogTitle>
            <DialogDescription className="space-y-2 pt-1 text-sm text-muted-foreground">
              <span>
                Are you sure you want to revoke the key{" "}
                <strong className="font-semibold text-foreground">
                  &ldquo;{keyToRevoke?.name}&rdquo;
                </strong>
                ?
              </span>
              <span className="block pt-1 font-medium text-destructive">
                Any integration using this key will immediately lose access. This action cannot be
                undone.
              </span>
            </DialogDescription>
          </DialogHeader>

          <DialogFooter className="gap-2 pt-2 sm:gap-0">
            <Button
              type="button"
              variant="outline"
              onClick={() => setKeyToRevoke(null)}
              data-testid="cancel-revoke-api-key-button"
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleRevoke}
              data-testid="confirm-revoke-api-key-button"
              className="gap-1.5"
            >
              <Trash2 className="size-3.5" />
              <span>Revoke Key</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function GenerateApiKeyDialog({
  orgId,
  open,
  onOpenChange,
  onKeyCreated,
}: {
  orgId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onKeyCreated: (key: OrgApiKeyResponse) => void;
}) {
  const [step, setStep] = useState<"form" | "success">("form");
  const [rawKey, setRawKey] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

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

  /**
   * Complete memory/state cleansing when dialog is closed or dismissed.
   * Ensures the raw key is strictly transient and never stored or cached.
   */
  const handleCleanClose = () => {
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
    setValue("scopes", next as GenerateApiKeyFormData["scopes"], { shouldValidate: true });
  };

  const handleSubmitForm = async (data: GenerateApiKeyFormData) => {
    setErrorMessage(null);
    setIsSubmitting(true);

    const payloadDays = data.expires_in_days === "none" ? null : Number(data.expires_in_days);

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
        setErrorMessage(errorText);
        toastManager.add({ title: "Generation Failed", description: errorText, type: "error" });
        setIsSubmitting(false);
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

      // Ephemeral secret storage for display step
      setRawKey(json.key);
      setStep("success");
      setIsSubmitting(false);

      toastManager.add({
        title: "API Key Generated",
        description: `API key "${json.name}" generated successfully.`,
        type: "success",
      });
    } catch {
      const msg = "Network error connecting to the API key service. Please try again.";
      setErrorMessage(msg);
      toastManager.add({ title: "Network Error", description: msg, type: "error" });
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && handleCleanClose()}>
      <DialogContent className="sm:max-w-lg" data-testid="generate-api-key-dialog-content">
        {step === "form" ? (
          <form onSubmit={handleSubmit(handleSubmitForm)} className="space-y-4">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 font-semibold text-foreground">
                <KeyRound className="size-5 text-primary" />
                <span>Generate New API Key</span>
              </DialogTitle>
              <DialogDescription>
                Organization API keys are headless machine-to-machine credentials for the public
                REST API. They are not tied to your user account.
              </DialogDescription>
            </DialogHeader>

            {errorMessage && (
              <Alert variant="destructive" data-testid="generate-api-key-error">
                <AlertTriangle className="size-4 shrink-0" />
                <AlertTitle>Error</AlertTitle>
                <AlertDescription>{errorMessage}</AlertDescription>
              </Alert>
            )}

            <div className="space-y-4 py-2">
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
                <Label className="text-sm font-medium text-foreground">Expiration</Label>
                <Select
                  value={expiresInDays ?? "90"}
                  disabled={isSubmitting}
                  onValueChange={(val) =>
                    setValue("expires_in_days", val, { shouldValidate: true })
                  }
                >
                  <SelectTrigger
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

              {/* Scopes */}
              <div className="space-y-2">
                <Label className="text-sm font-medium text-foreground">
                  Scopes <span className="text-destructive">*</span>
                </Label>
                <div className="space-y-2 rounded-lg border border-border/70 p-3">
                  {ORG_API_KEY_SCOPE_OPTIONS.map((scope) => (
                    <label
                      key={scope.value}
                      className="flex cursor-pointer items-start gap-2.5 rounded-md p-1.5 transition-colors hover:bg-muted/50"
                      data-testid={`api-key-scope-option-${scope.value}`}
                    >
                      <Checkbox
                        checked={selectedScopes.includes(scope.value)}
                        onCheckedChange={() => toggleScope(scope.value)}
                        disabled={isSubmitting}
                        className="mt-0.5"
                        data-testid={`api-key-scope-checkbox-${scope.value}`}
                      />
                      <span className="space-y-0.5">
                        <span className="block font-mono text-xs font-semibold text-foreground">
                          {scope.label}
                        </span>
                        <span className="block text-xs text-muted-foreground">
                          {scope.description}
                        </span>
                      </span>
                    </label>
                  ))}
                </div>
                {errors.scopes && (
                  <p className="text-xs font-medium text-destructive">
                    {errors.scopes.message as string}
                  </p>
                )}
              </div>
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
                <KeyRound className="size-3.5" />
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

/**
 * Post-generation secret display. The raw key is shown exactly once and wiped
 * from memory when this step is dismissed.
 */
function ApiKeySecretDisplay({ rawKey, onDone }: { rawKey: string; onDone: () => void }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    if (!rawKey) return;

    try {
      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(rawKey);
      } else {
        const textArea = document.createElement("textarea");
        textArea.value = rawKey;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand("copy");
        document.body.removeChild(textArea);
      }

      setCopied(true);
      toastManager.add({
        title: "Copied to Clipboard",
        description: "API key copied to clipboard.",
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
    <div className="space-y-5" data-testid="api-key-secret-display-container">
      <DialogHeader>
        <DialogTitle className="flex items-center gap-2 font-semibold text-foreground">
          <ShieldCheck className="size-5 text-emerald-500" />
          <span>API Key Generated</span>
        </DialogTitle>
        <DialogDescription>Your new organization API key has been generated.</DialogDescription>
      </DialogHeader>

      {/* Crucial Security Warning */}
      <Alert
        variant="destructive"
        className="border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300"
        data-testid="api-key-secret-warning"
      >
        <AlertTriangle className="size-4 shrink-0 text-red-600 dark:text-red-400" />
        <AlertDescription className="text-xs font-bold leading-snug sm:text-sm">
          Make sure to copy your API key now. You won&apos;t be able to see it again!
        </AlertDescription>
      </Alert>

      {/* Heavily Styled Secret Container */}
      <div className="space-y-2">
        <Label className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Raw API Key Secret
        </Label>
        <div
          className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-muted/60 p-3 shadow-inner"
          data-testid="api-key-secret-box"
        >
          <pre
            className="flex-1 select-all overflow-x-auto py-1 font-mono text-xs font-semibold text-foreground"
            data-testid="raw-api-key-value"
          >
            {rawKey}
          </pre>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleCopy}
            className="gap-1.5 shrink-0 font-medium shadow-xs"
            data-testid="copy-api-key-button"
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
          data-testid="close-api-key-secret-dialog-button"
        >
          I have copied my key
        </Button>
      </DialogFooter>
    </div>
  );
}
