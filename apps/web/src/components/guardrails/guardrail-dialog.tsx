"use client";

import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Shield,
  ShieldAlert,
  AlertTriangle,
  Info,
  Sparkles,
  AlertCircle,
  Plus,
} from "lucide-react";
import {
  createGuardrailSchema,
  type CreateGuardrailInput,
  type GuardrailWithRepo,
  type GuardrailSeverity,
} from "@/lib/validations/guardrail";
import type { OrgRole } from "@/lib/validations/org";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toastManager } from "@/components/ui/toast";

export interface RepoOption {
  id: string;
  fullName: string;
  isActive?: boolean;
}

export interface GuardrailDialogProps {
  orgId: string;
  currentUserRole: OrgRole;
  repos: RepoOption[];
  guardrail?: GuardrailWithRepo | null;
  createDefaults?: Pick<CreateGuardrailInput, "name" | "description" | "severity">;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onSuccess?: (savedGuardrail: GuardrailWithRepo, isEdit: boolean) => void;
  trigger?: React.ReactElement;
}

const MAX_DESCRIPTION_LENGTH = 2000;
const DEFAULT_VALUES: CreateGuardrailInput = {
  name: "",
  description: "",
  severity: "warning",
  repo_id: null,
  is_active: true,
};

/** Edits guardrail instructions, scope, and enforcement severity. */
export function GuardrailDialog({
  orgId,
  currentUserRole,
  repos,
  guardrail,
  createDefaults,
  open: controlledOpen,
  onOpenChange: setControlledOpen,
  onSuccess,
  trigger,
}: GuardrailDialogProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = isControlled ? setControlledOpen! : setInternalOpen;

  const isEdit = Boolean(guardrail);
  const canManage = currentUserRole === "owner" || currentUserRole === "maintainer";

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateGuardrailInput>({
    resolver: zodResolver(createGuardrailSchema),
    defaultValues: DEFAULT_VALUES,
  });

  useEffect(() => {
    if (open) {
      setErrorMessage(null);
      if (guardrail) {
        reset({
          name: guardrail.name,
          description: guardrail.description,
          severity: guardrail.severity,
          repo_id: guardrail.repoId || null,
          is_active: guardrail.isActive,
        });
      } else {
        reset({ ...DEFAULT_VALUES, ...createDefaults });
      }
    }
  }, [open, guardrail, createDefaults, reset]);

  const selectedSeverity = watch("severity") as GuardrailSeverity;
  const selectedRepoId = watch("repo_id");
  const descriptionValue = watch("description") || "";
  const descriptionLength = descriptionValue.length;

  const severityOptions: Array<{
    value: GuardrailSeverity;
    label: string;
    description: string;
    icon: typeof Shield;
  }> = [
    {
      value: "strict",
      label: "Strict (Blocker)",
      description: "Blocks PR approval or auto-rejects issues if standard is violated.",
      icon: ShieldAlert,
    },
    {
      value: "warning",
      label: "Warning",
      description: "Flags review warnings in PR comments for maintainer attention.",
      icon: AlertTriangle,
    },
    {
      value: "info",
      label: "Informational",
      description: "Provides helpful AI notes and suggestions without blocking.",
      icon: Info,
    },
  ];

  const onSubmit = async (values: CreateGuardrailInput) => {
    setErrorMessage(null);

    const payload = {
      name: values.name.trim(),
      description: values.description.trim(),
      severity: values.severity,
      repo_id: values.repo_id && values.repo_id.trim() !== "" ? values.repo_id : null,
      is_active: values.is_active ?? true,
    };

    try {
      const url = isEdit
        ? `/api/orgs/${orgId}/guardrails/${guardrail!.id}`
        : `/api/orgs/${orgId}/guardrails`;

      const method = isEdit ? "PATCH" : "POST";

      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok) {
        const errorMsg =
          data.error || (isEdit ? "Failed to update guardrail." : "Failed to create guardrail.");
        setErrorMessage(errorMsg);
        toastManager.add({
          title: isEdit ? "Update Failed" : "Creation Failed",
          description: errorMsg,
          type: "error",
        });
        return;
      }

      toastManager.add({
        title: isEdit ? "Guardrail Updated" : "Guardrail Created",
        description: `Successfully ${isEdit ? "updated" : "created"} "${values.name}".`,
        type: "success",
      });

      onSuccess?.(data as GuardrailWithRepo, isEdit);
      setOpen(false);
      reset();
    } catch {
      const netMsg = "Network error connecting to the server. Please try again.";
      setErrorMessage(netMsg);
      toastManager.add({
        title: "Network Error",
        description: netMsg,
        type: "error",
      });
    }
  };

  if (!canManage && !isControlled) {
    return null;
  }

  const activeRepos = repos.filter((r) => r.isActive !== false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger ? (
        <DialogTrigger render={trigger} />
      ) : !isControlled ? (
        <DialogTrigger
          render={
            <Button
              size="sm"
              className="gap-2 font-medium"
              disabled={!canManage}
              data-testid="create-guardrail-button"
            >
              <Plus aria-hidden="true" className="size-4" />
              <span>Create Guardrail</span>
            </Button>
          }
        />
      ) : null}

      <DialogContent className="overflow-y-auto motion-reduce:transition-none sm:max-w-xl">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Shield aria-hidden="true" className="size-5 text-primary" />
              <span>{isEdit ? "Edit Custom Guardrail" : "Create Custom Guardrail"}</span>
            </DialogTitle>
            <DialogDescription>
              Define coding standards and compliance rules for the AI Project Brain to enforce
              during automated PR reviews and issue triage.
            </DialogDescription>
          </DialogHeader>

          {errorMessage && (
            <Alert variant="destructive" className="wrap-anywhere">
              <AlertCircle aria-hidden="true" className="size-4" />
              <AlertDescription>{errorMessage}</AlertDescription>
            </Alert>
          )}

          <div className="space-y-4 py-1">
            {/* Rule Name */}
            <div className="space-y-1.5">
              <Label htmlFor="guardrail-name" className="text-sm font-medium">
                Rule Name{" "}
                <span aria-hidden="true" className="text-destructive">
                  *
                </span>
              </Label>
              <Input
                id="guardrail-name"
                data-testid="guardrail-name-input"
                placeholder="e.g. Enforce Conventional Commits"
                disabled={isSubmitting}
                aria-required="true"
                aria-describedby="guardrail-name-help"
                aria-invalid={Boolean(errors.name)}
                {...register("name")}
              />
              {errors.name ? (
                <p id="guardrail-name-help" className="text-destructive text-xs font-medium">
                  {errors.name.message}
                </p>
              ) : (
                <p id="guardrail-name-help" className="text-muted-foreground text-xs">
                  A short, descriptive title summarizing the policy.
                </p>
              )}
            </div>

            {/* Scope / Repository Selection */}
            <div className="space-y-1.5">
              <Label htmlFor="guardrail-repo" className="text-sm font-medium">
                Repository Scope
              </Label>
              <div className="relative">
                <select
                  id="guardrail-repo"
                  data-testid="guardrail-repo-select"
                  value={selectedRepoId || ""}
                  disabled={isSubmitting}
                  onChange={(e) => {
                    const val = e.target.value;
                    setValue("repo_id", val === "" ? null : val, { shouldValidate: true });
                  }}
                  className="h-9 w-full min-w-0 rounded-(--radius-control) border border-input bg-background px-3 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background"
                >
                  <option value="">🌐 All Repositories (Global Organization Policy)</option>
                  {activeRepos.map((r) => (
                    <option key={r.id} value={r.id}>
                      📁 {r.fullName}
                    </option>
                  ))}
                </select>
              </div>
              <p className="text-muted-foreground text-xs">
                Apply globally across all repositories or scope to a specific repository.
              </p>
            </div>

            {/* Severity Level */}
            <fieldset className="min-w-0 space-y-2">
              <legend className="mb-2 text-sm font-medium">
                Enforcement Severity{" "}
                <span aria-hidden="true" className="text-destructive">
                  *
                </span>
              </legend>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                {severityOptions.map((opt) => {
                  const Icon = opt.icon;
                  const isSelected = selectedSeverity === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      data-testid={`severity-option-${opt.value}`}
                      disabled={isSubmitting}
                      aria-pressed={isSelected}
                      onClick={() => setValue("severity", opt.value, { shouldValidate: true })}
                      className={`flex cursor-pointer flex-col items-start gap-1.5 rounded-(--radius-control) border p-3 text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${
                        isSelected
                          ? `border-primary bg-surface text-foreground ring-1 ring-primary`
                          : `border-input bg-background text-foreground hover:bg-surface`
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-medium text-xs">
                        <Icon aria-hidden="true" className="size-3.5" />
                        <span className="capitalize">{opt.label}</span>
                      </div>
                      <span className="text-xs leading-tight text-muted-foreground">
                        {opt.description}
                      </span>
                    </button>
                  );
                })}
              </div>
              {errors.severity && (
                <p className="text-destructive text-xs font-medium">{errors.severity.message}</p>
              )}
            </fieldset>

            {/* AI Instructions / Description */}
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label
                  htmlFor="guardrail-description"
                  className="flex items-center gap-1 text-sm font-medium"
                >
                  <Sparkles aria-hidden="true" className="size-3.5 text-primary" />
                  <span>AI Prompt Instructions</span>
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                </Label>
                <span
                  className={`text-xs tabular-nums ${
                    descriptionLength > MAX_DESCRIPTION_LENGTH
                      ? "text-destructive font-semibold"
                      : "text-muted-foreground"
                  }`}
                >
                  {descriptionLength} / {MAX_DESCRIPTION_LENGTH}
                </span>
              </div>
              <Textarea
                id="guardrail-description"
                data-testid="guardrail-description-input"
                rows={4}
                placeholder="Write specific, deterministic instructions for the AI reviewer. E.g.:&#10;Require all commit messages and PR titles to follow the Conventional Commits specification (feat, fix, chore, docs, refactor). If any commit does not conform, flag it with actionable recommendations."
                disabled={isSubmitting}
                aria-required="true"
                aria-describedby="guardrail-description-help"
                aria-invalid={Boolean(errors.description)}
                {...register("description")}
                className="text-sm leading-relaxed"
              />
              {errors.description ? (
                <p id="guardrail-description-help" className="text-destructive text-xs font-medium">
                  {errors.description.message}
                </p>
              ) : (
                <p id="guardrail-description-help" className="text-muted-foreground text-xs">
                  Clearly instruct the AI on what conditions trigger a violation and what feedback
                  to provide.
                </p>
              )}
            </div>
          </div>

          <DialogFooter className="gap-2 sm:gap-0 pt-2">
            <DialogClose render={<Button variant="outline" disabled={isSubmitting} />}>
              Cancel
            </DialogClose>
            <Button
              type="submit"
              data-testid="submit-guardrail-button"
              loading={isSubmitting}
              disabled={isSubmitting || descriptionLength > MAX_DESCRIPTION_LENGTH}
              className="font-medium"
            >
              {isEdit ? "Save Changes" : "Create Guardrail"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
