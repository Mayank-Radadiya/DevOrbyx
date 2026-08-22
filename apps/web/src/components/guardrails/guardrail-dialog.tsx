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
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  onSuccess?: (savedGuardrail: GuardrailWithRepo, isEdit: boolean) => void;
  trigger?: React.ReactElement;
}

const MAX_DESCRIPTION_LENGTH = 2000;

export function GuardrailDialog({
  orgId,
  currentUserRole,
  repos,
  guardrail,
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
    defaultValues: {
      name: "",
      description: "",
      severity: "warning",
      repo_id: null,
      is_active: true,
    },
  });

  // Keep form synced with editing guardrail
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
        reset({
          name: "",
          description: "",
          severity: "warning",
          repo_id: null,
          is_active: true,
        });
      }
    }
  }, [open, guardrail, reset]);

  const selectedSeverity = watch("severity") as GuardrailSeverity;
  const selectedRepoId = watch("repo_id");
  const descriptionValue = watch("description") || "";
  const descriptionLength = descriptionValue.length;

  const severityOptions: Array<{
    value: GuardrailSeverity;
    label: string;
    description: string;
    icon: typeof Shield;
    badgeStyle: string;
  }> = [
    {
      value: "strict",
      label: "Strict (Blocker)",
      description: "Blocks PR approval or auto-rejects issues if standard is violated.",
      icon: ShieldAlert,
      badgeStyle: "border-red-500/40 text-red-400 bg-red-500/10",
    },
    {
      value: "warning",
      label: "Warning",
      description: "Flags review warnings in PR comments for maintainer attention.",
      icon: AlertTriangle,
      badgeStyle: "border-amber-500/40 text-amber-500 bg-amber-500/10",
    },
    {
      value: "info",
      label: "Informational",
      description: "Provides helpful AI notes and suggestions without blocking.",
      icon: Info,
      badgeStyle: "border-blue-500/40 text-blue-400 bg-blue-500/10",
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
              <Plus className="size-4" />
              <span>Create Guardrail</span>
            </Button>
          }
        />
      ) : null}

      <DialogContent className="sm:max-w-xl">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Shield className="size-5 text-primary" />
              <span>{isEdit ? "Edit Custom Guardrail" : "Create Custom Guardrail"}</span>
            </DialogTitle>
            <DialogDescription>
              Define coding standards and compliance rules for the AI Project Brain to enforce
              during automated PR reviews and issue triage.
            </DialogDescription>
          </DialogHeader>

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-destructive text-sm"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <p className="leading-tight">{errorMessage}</p>
            </div>
          )}

          <div className="space-y-4 py-1">
            {/* Rule Name */}
            <div className="space-y-1.5">
              <Label htmlFor="guardrail-name" className="text-sm font-medium">
                Rule Name <span className="text-destructive">*</span>
              </Label>
              <Input
                id="guardrail-name"
                data-testid="guardrail-name-input"
                placeholder="e.g. Enforce Conventional Commits"
                disabled={isSubmitting}
                aria-invalid={Boolean(errors.name)}
                {...register("name")}
              />
              {errors.name ? (
                <p className="text-destructive text-xs font-medium">{errors.name.message}</p>
              ) : (
                <p className="text-muted-foreground text-xs">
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
                  className="h-9 w-full rounded-lg border border-input bg-background px-3 py-1.5 text-sm text-foreground shadow-xs outline-none transition-all focus:border-ring focus:ring-1 focus:ring-ring"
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
            <div className="space-y-2">
              <Label className="text-sm font-medium">
                Enforcement Severity <span className="text-destructive">*</span>
              </Label>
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
                      onClick={() => setValue("severity", opt.value, { shouldValidate: true })}
                      className={`flex flex-col items-start gap-1.5 rounded-lg border p-3 text-left transition-all outline-none ${
                        isSelected
                          ? `border-primary bg-primary/10 text-foreground ring-1 ring-primary`
                          : `border-border bg-card text-muted-foreground hover:bg-accent/40 hover:text-foreground`
                      }`}
                    >
                      <div className="flex items-center gap-1.5 font-medium text-xs">
                        <Icon className="size-3.5" />
                        <span className="capitalize">{opt.label}</span>
                      </div>
                      <span className="text-[11px] leading-tight text-muted-foreground">
                        {opt.description}
                      </span>
                    </button>
                  );
                })}
              </div>
              {errors.severity && (
                <p className="text-destructive text-xs font-medium">{errors.severity.message}</p>
              )}
            </div>

            {/* AI Instructions / Description */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label
                  htmlFor="guardrail-description"
                  className="flex items-center gap-1 text-sm font-medium"
                >
                  <Sparkles className="size-3.5 text-primary" />
                  <span>AI Prompt Instructions</span>
                  <span className="text-destructive">*</span>
                </Label>
                <span
                  className={`text-xs ${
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
                aria-invalid={Boolean(errors.description)}
                {...register("description")}
                className="font-mono text-xs leading-relaxed"
              />
              {errors.description ? (
                <p className="text-destructive text-xs font-medium">{errors.description.message}</p>
              ) : (
                <p className="text-muted-foreground text-xs">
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
