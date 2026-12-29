"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import Link from "next/link";
import { AlertCircle, ArrowRight, Building2, Globe, Loader2 } from "lucide-react";
import { createOrgSchema, type CreateOrgInput, slugify } from "@/lib/validations/org";
import { handleApiError } from "@/lib/utils/error-handler";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { LEGAL_PATHS } from "@/lib/legal";
import type { WizardOrg } from "./wizard";

interface StepOrgProps {
  initialOrg: WizardOrg | null;
  onOrgCreated: (org: WizardOrg) => void;
}

/**
 * Wizard Step 1: Create Organization (Task 170).
 * POSTs to /api/orgs (creator becomes owner). A 409 slug collision is
 * surfaced inline on the slug field so the user picks another slug.
 * If the user already has an org (drop-off resume), we continue with it.
 */
export function StepOrg({ initialOrg, onOrgCreated }: StepOrgProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSlugManuallyEdited, setIsSlugManuallyEdited] = useState(false);
  const [tosAccepted, setTosAccepted] = useState(false);
  const [privacyAccepted, setPrivacyAccepted] = useState(false);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateOrgInput>({
    resolver: zodResolver(createOrgSchema),
    defaultValues: { name: "", slug: "" },
    mode: "onBlur",
  });

  const slugValue = watch("slug");

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newName = e.target.value;
    setValue("name", newName, { shouldValidate: true });
    if (!isSlugManuallyEdited) {
      setValue("slug", slugify(newName), { shouldValidate: true });
    }
  };

  const handleSlugChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawValue = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "");
    setIsSlugManuallyEdited(rawValue.length > 0);
    setValue("slug", rawValue, { shouldValidate: true });
  };

  const onSubmit = async (values: CreateOrgInput) => {
    if (!tosAccepted || !privacyAccepted) {
      setServerError("You must accept both the Terms of Service and Privacy Policy to continue.");
      return;
    }

    setServerError(null);
    try {
      // Record user consent explicitly
      fetch("/api/users/me/consent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tosAccepted: true, privacyAccepted: true }),
      }).catch(() => {});

      const response = await fetch("/api/orgs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(values),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        if (response.status === 409) {
          setError("slug", {
            type: "server",
            message: data.error || "An organization with this slug already exists",
          });
          return;
        }
        if (response.status === 400 && data.details) {
          const fieldErrors = data.details as Record<string, string[] | undefined>;
          if (fieldErrors.name?.length)
            setError("name", { type: "server", message: fieldErrors.name[0] });
          if (fieldErrors.slug?.length)
            setError("slug", { type: "server", message: fieldErrors.slug[0] });
          return;
        }
        setServerError(await handleApiError("Failed to create organization", data));
        return;
      }

      onOrgCreated({
        id: data.id,
        name: data.name,
        slug: data.slug,
        githubInstallationId: data.githubInstallationId ?? null,
        onboardingCompleted: false,
      });
    } catch {
      setServerError(
        await handleApiError(
          "Failed to create organization",
          undefined,
          "A network error occurred. Please check your connection and try again."
        )
      );
    }
  };

  // Drop-off resume: an org already exists for this user (server-provided).
  if (initialOrg) {
    return (
      <div className="space-y-4 text-center" data-testid="step-org-resume">
        <div className="mx-auto flex size-12 items-center justify-center rounded-xl border border-hairline bg-surface text-text">
          <Building2 className="size-6" />
        </div>
        <div>
          <h2 className="text-lg font-semibold">Welcome back</h2>
          <p className="mt-1 text-sm text-text-muted">
            Your organization{" "}
            <span className="block min-w-0 truncate font-medium text-text" title={initialOrg.name}>
              {initialOrg.name}
            </span>{" "}
            is already created. Continue where you left off.
          </p>
        </div>
        <Button onClick={() => onOrgCreated(initialOrg)} data-testid="step-org-continue-btn">
          Continue
          <ArrowRight className="size-4" />
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate data-testid="step-org">
      <div>
        <h2 className="text-lg font-semibold">Create your organization</h2>
        <p className="mt-1 text-sm text-text-muted">
          This becomes your workspace for repositories, reviews, and team members.
        </p>
      </div>

      {serverError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-hairline bg-tint-danger p-3.5 text-xs text-danger"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <p>{serverError}</p>
        </div>
      )}

      <div className="space-y-2">
        <label
          htmlFor="wizard-org-name"
          className="flex items-center gap-1.5 text-xs font-medium text-text"
        >
          <Building2 className="size-3.5 text-text-muted" />
          Organization Name
        </label>
        <Input
          id="wizard-org-name"
          type="text"
          placeholder="e.g. Acme Corporation"
          disabled={isSubmitting}
          aria-invalid={Boolean(errors.name)}
          data-testid="step-org-name-input"
          {...register("name", { onChange: handleNameChange })}
        />
        {errors.name ? (
          <p className="text-xs font-medium text-danger">{errors.name.message}</p>
        ) : (
          <p className="text-[11px] text-text-muted">The display name of your team.</p>
        )}
      </div>

      <div className="space-y-2">
        <label
          htmlFor="wizard-org-slug"
          className="flex items-center gap-1.5 text-xs font-medium text-text"
        >
          <Globe className="size-3.5 text-text-muted" />
          Workspace URL Slug
        </label>
        <Input
          id="wizard-org-slug"
          type="text"
          placeholder="acme-corp"
          disabled={isSubmitting}
          value={slugValue || ""}
          aria-invalid={Boolean(errors.slug)}
          className="font-mono"
          data-testid="step-org-slug-input"
          onChange={handleSlugChange}
        />
        {errors.slug ? (
          <p className="text-xs font-medium text-danger" data-testid="step-org-slug-error">
            {errors.slug.message}
          </p>
        ) : (
          <p className="text-[11px] text-text-muted">
            Lowercase letters, numbers, and hyphens only. Used in your dashboard URL.
          </p>
        )}
      </div>

      {/* Task 183: Terms of Service & Privacy Policy Acceptance Checkboxes */}
      <div className="space-y-3 rounded-xl border border-hairline bg-surface p-3.5">
        <div className="flex items-start gap-2.5">
          <Checkbox
            id="wizard-tos-checkbox"
            checked={tosAccepted}
            onCheckedChange={setTosAccepted}
            disabled={isSubmitting}
            data-testid="wizard-tos-checkbox"
          />
          <label
            htmlFor="wizard-tos-checkbox"
            className="cursor-pointer text-xs text-text leading-relaxed"
          >
            I accept the{" "}
            <Link
              href={LEGAL_PATHS.tos}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-primary underline underline-offset-2 hover:text-primary"
            >
              Terms of Service
            </Link>
          </label>
        </div>

        <div className="flex items-start gap-2.5">
          <Checkbox
            id="wizard-privacy-checkbox"
            checked={privacyAccepted}
            onCheckedChange={setPrivacyAccepted}
            disabled={isSubmitting}
            data-testid="wizard-privacy-checkbox"
          />
          <label
            htmlFor="wizard-privacy-checkbox"
            className="cursor-pointer text-xs text-text leading-relaxed"
          >
            I accept the{" "}
            <Link
              href={LEGAL_PATHS.privacy}
              target="_blank"
              rel="noopener noreferrer"
              className="font-medium text-primary underline underline-offset-2 hover:text-primary"
            >
              Privacy Policy
            </Link>
          </label>
        </div>
      </div>

      <Button
        type="submit"
        disabled={isSubmitting || !tosAccepted || !privacyAccepted}
        className="w-full"
        data-testid="step-org-submit-btn"
      >
        {isSubmitting ? (
          <>
            <Loader2 className="size-4 motion-safe:animate-spin" />
            Creating organization…
          </>
        ) : (
          <>
            Create organization
            <ArrowRight className="size-4" />
          </>
        )}
      </Button>
    </form>
  );
}
