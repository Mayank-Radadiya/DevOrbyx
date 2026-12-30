"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { motion, AnimatePresence } from "motion/react";
import { AlertCircle, ArrowRight, Building2, Check, Globe, Loader2, Sparkles } from "lucide-react";
import { createOrgSchema, type CreateOrgInput, slugify } from "@/lib/validations/org";
import { handleApiError } from "@/lib/utils/error-handler";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";

/** Standard high-craft cubic-bezier ease curve */
const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

export function CreateOrgForm() {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSlugManuallyEdited, setIsSlugManuallyEdited] = useState(false);
  const [isMac, setIsMac] = useState(true);
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (typeof navigator !== "undefined" && !/(Mac|iPhone|iPod|iPad)/i.test(navigator.platform)) {
      setIsMac(false);
    }
  }, []);

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<CreateOrgInput>({
    resolver: zodResolver(createOrgSchema),
    defaultValues: {
      name: "",
      slug: "",
    },
    mode: "onBlur",
  });

  const slugValue = watch("slug");
  const nameValue = watch("name");

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const newName = e.target.value;
    setValue("name", newName, { shouldValidate: true });

    if (!isSlugManuallyEdited) {
      const generatedSlug = slugify(newName);
      setValue("slug", generatedSlug, { shouldValidate: true });
    }
  };

  const handleSlugChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const rawValue = e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "");
    setIsSlugManuallyEdited(rawValue.length > 0);
    setValue("slug", rawValue, { shouldValidate: true });
  };

  const onSubmit = async (values: CreateOrgInput) => {
    setServerError(null);

    try {
      const response = await fetch("/api/orgs", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(values),
      });

      const data = await response.json();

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
          if (fieldErrors.name && fieldErrors.name.length > 0) {
            setError("name", { type: "server", message: fieldErrors.name[0] });
          }
          if (fieldErrors.slug && fieldErrors.slug.length > 0) {
            setError("slug", { type: "server", message: fieldErrors.slug[0] });
          }
          return;
        }

        setServerError(await handleApiError("Failed to create organization", data));
        return;
      }

      // Success: redirect to newly created organization workspace
      router.push(`/dashboard/${data.slug}`);
      router.refresh();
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

  // Global Keyboard Shortcut: ⌘+Enter or Ctrl+Enter to submit
  const handleFormSubmit = useCallback(() => {
    if (formRef.current && !isSubmitting) {
      formRef.current.requestSubmit();
    }
  }, [isSubmitting]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        handleFormSubmit();
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleFormSubmit]);

  const isSlugValid = Boolean(slugValue && slugValue.length >= 2 && !errors.slug);

  return (
    <form
      ref={formRef}
      onSubmit={handleSubmit(onSubmit)}
      className="space-y-6 select-none"
      noValidate
    >
      {/* Animated Server Error Banner */}
      <AnimatePresence>
        {serverError && (
          <motion.div
            initial={{ opacity: 0, height: 0, marginTop: 0 }}
            animate={{ opacity: 1, height: "auto", marginTop: 16 }}
            exit={{ opacity: 0, height: 0, marginTop: 0 }}
            transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
            className="overflow-hidden"
          >
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-hairline bg-tint-danger p-3.5 text-xs text-danger"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-danger" />
              <div className="flex-1">
                <div className="font-medium text-danger">Provisioning Alert</div>
                <p className="mt-0.5 leading-relaxed opacity-90">{serverError}</p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Organization Name Field */}
      <div className="space-y-2">
        <label
          htmlFor="org-name"
          className="flex items-center justify-between font-sans text-xs font-medium text-text"
        >
          <span className="flex items-center gap-1.5">
            <Building2 className="size-3.5 text-text-muted" />
            Organization Name
          </span>
          <span className="text-[10px] text-text-muted font-mono">
            {nameValue?.length || 0}/255
          </span>
        </label>
        <Input
          id="org-name"
          type="text"
          size="lg"
          placeholder="e.g. Acme Corporation"
          disabled={isSubmitting}
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? "org-name-error" : "org-name-desc"}
          className="h-11 rounded-xl sm:h-11"
          {...register("name", {
            onChange: handleNameChange,
          })}
        />
        {errors.name ? (
          <p id="org-name-error" className="text-xs font-medium text-danger">
            {errors.name.message}
          </p>
        ) : (
          <p id="org-name-desc" className="text-[11px] text-text-muted">
            The display name of your organization or engineering team.
          </p>
        )}
      </div>

      {/* Workspace URL Slug Field */}
      <div className="space-y-2">
        <label
          htmlFor="org-slug"
          className="flex items-center justify-between font-sans text-xs font-medium text-text"
        >
          <span className="flex items-center gap-1.5">
            <Globe className="size-3.5 text-text-muted" />
            Workspace URL Slug
          </span>
          {isSlugValid && (
            <span className="flex items-center gap-1 font-mono text-[10px] text-success font-medium">
              <Check className="size-3" />
              Available
            </span>
          )}
        </label>
        <div className="flex items-center overflow-hidden rounded-lg border border-border-control bg-bg focus-within:border-hairline focus-within:bg-bg focus-within:ring-2 focus-within:ring-primary focus-within:ring-offset-2 focus-within:ring-offset-bg">
          <span className="hidden border-r border-hairline bg-surface px-3 py-2.5 font-mono text-xs text-text-muted sm:inline-block">
            devorbit.com/dashboard/
          </span>
          <Input
            unstyled
            nativeInput
            id="org-slug"
            type="text"
            size="lg"
            placeholder="acme-corp"
            disabled={isSubmitting}
            value={slugValue || ""}
            aria-invalid={Boolean(errors.slug)}
            aria-describedby={errors.slug ? "org-slug-error" : "org-slug-desc"}
            className="min-w-0 flex-1 border-0 bg-transparent font-mono text-sm dark:bg-transparent"
            onChange={handleSlugChange}
          />
        </div>
        {errors.slug ? (
          <p id="org-slug-error" className="text-xs font-medium text-danger">
            {errors.slug.message}
          </p>
        ) : (
          <p id="org-slug-desc" className="text-[11px] text-text-muted">
            Used in your workspace URL. Only lowercase letters, numbers, and hyphens.
          </p>
        )}
      </div>

      {/* Primary Submit Button */}
      <div className="pt-2">
        <Button
          type="submit"
          size="xl"
          disabled={isSubmitting}
          className="h-11 w-full justify-between gap-2 px-4 sm:h-11"
        >
          {/* Left Slot: Action Glyph & Label */}
          <div className="flex items-center gap-2.5">
            <Sparkles className="size-4 shrink-0" aria-hidden="true" />
            <span className="font-medium">
              {isSubmitting ? "Provisioning Workspace…" : "Create Organization"}
            </span>
          </div>

          {/* Right Slot: Individual tactile keyboard keycaps or status spinner */}
          <div className="flex items-center justify-end">
            {isSubmitting ? (
              <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />
            ) : (
              <div className="flex items-center gap-2">
                {/* Fixed Distinct Hardware-style Keycaps */}
                <div className="hidden sm:flex items-center gap-1">
                  <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border border-hairline bg-surface px-1.5 font-mono text-[10px] font-semibold text-text-muted">
                    {isMac ? "⌘" : "Ctrl"}
                  </kbd>
                  <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border border-hairline bg-surface px-1.5 font-mono text-[10px] font-semibold text-text-muted">
                    ↵
                  </kbd>
                </div>
                <ArrowRight className="size-4 shrink-0" aria-hidden="true" />
              </div>
            )}
          </div>
        </Button>
      </div>
    </form>
  );
}
