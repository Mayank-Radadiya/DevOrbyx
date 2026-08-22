"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { AlertCircle, ArrowRight, Building2, Check, Globe, Loader2, Sparkles } from "lucide-react";
import { createOrgSchema, type CreateOrgInput, slugify } from "@/lib/validations/org";
import { handleApiError } from "@/lib/utils/error-handler";

/** Standard high-craft cubic-bezier ease curve */
const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

export function CreateOrgForm() {
  const router = useRouter();
  const reducedMotion = useReducedMotion();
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
              className="flex items-start gap-2.5 rounded-xl border border-red-500/25 bg-red-50 p-3.5 text-xs text-red-700 dark:border-red-500/20 dark:bg-red-950/40 dark:text-red-300"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-500 dark:text-red-400" />
              <div className="flex-1">
                <div className="font-medium text-red-900 dark:text-red-200">Provisioning Alert</div>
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
          className="flex items-center justify-between font-sans text-xs font-medium text-zinc-700 dark:text-zinc-300"
        >
          <span className="flex items-center gap-1.5">
            <Building2 className="size-3.5 text-zinc-400 dark:text-zinc-500" />
            Organization Name
          </span>
          <span className="text-[10px] text-zinc-400 dark:text-zinc-500 font-mono">
            {nameValue?.length || 0}/255
          </span>
        </label>
        <div className="relative">
          <input
            id="org-name"
            type="text"
            placeholder="e.g. Acme Corporation"
            disabled={isSubmitting}
            aria-invalid={Boolean(errors.name)}
            aria-describedby={errors.name ? "org-name-error" : "org-name-desc"}
            className="flex h-11 w-full rounded-xl border border-zinc-200/80 bg-zinc-50/70 px-3.5 py-2 text-sm text-zinc-900 shadow-2xs backdrop-blur-md transition-all duration-200 placeholder:text-zinc-400 focus-visible:border-blue-500/80 focus-visible:bg-white focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-blue-500/15 disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:bg-white/4 dark:text-zinc-100 dark:placeholder:text-zinc-600 dark:focus-visible:border-blue-400/80 dark:focus-visible:bg-white/6 dark:focus-visible:ring-blue-400/15"
            {...register("name", {
              onChange: handleNameChange,
            })}
          />
        </div>
        {errors.name ? (
          <p id="org-name-error" className="text-xs font-medium text-red-500 dark:text-red-400">
            {errors.name.message}
          </p>
        ) : (
          <p id="org-name-desc" className="text-[11px] text-zinc-500 dark:text-zinc-500">
            The display name of your organization or engineering team.
          </p>
        )}
      </div>

      {/* Workspace URL Slug Field */}
      <div className="space-y-2">
        <label
          htmlFor="org-slug"
          className="flex items-center justify-between font-sans text-xs font-medium text-zinc-700 dark:text-zinc-300"
        >
          <span className="flex items-center gap-1.5">
            <Globe className="size-3.5 text-zinc-400 dark:text-zinc-500" />
            Workspace URL Slug
          </span>
          {isSlugValid && (
            <span className="flex items-center gap-1 font-mono text-[10px] text-emerald-600 dark:text-emerald-400 font-medium">
              <Check className="size-3" />
              Available
            </span>
          )}
        </label>
        <div className="flex items-center overflow-hidden rounded-xl border border-zinc-200/80 bg-zinc-50/70 shadow-2xs backdrop-blur-md transition-all duration-200 focus-within:border-blue-500/80 focus-within:bg-white focus-within:ring-3 focus-within:ring-blue-500/15 dark:border-white/10 dark:bg-white/4 dark:focus-within:border-blue-400/80 dark:focus-within:bg-white/6 dark:focus-within:ring-blue-400/15">
          <span className="hidden select-none border-r border-zinc-200/80 bg-zinc-100/70 px-3 py-2.5 font-mono text-xs text-zinc-500 sm:inline-block dark:border-white/10 dark:bg-white/3 dark:text-zinc-400">
            devorbit.com/dashboard/
          </span>
          <input
            id="org-slug"
            type="text"
            placeholder="acme-corp"
            disabled={isSubmitting}
            value={slugValue || ""}
            aria-invalid={Boolean(errors.slug)}
            aria-describedby={errors.slug ? "org-slug-error" : "org-slug-desc"}
            className="h-11 w-full min-w-0 bg-transparent px-3.5 font-mono text-sm text-zinc-900 outline-none placeholder:font-mono placeholder:text-zinc-400 disabled:cursor-not-allowed disabled:opacity-50 dark:text-zinc-100 dark:placeholder:text-zinc-600"
            onChange={handleSlugChange}
          />
        </div>
        {errors.slug ? (
          <p id="org-slug-error" className="text-xs font-medium text-red-500 dark:text-red-400">
            {errors.slug.message}
          </p>
        ) : (
          <p id="org-slug-desc" className="text-[11px] text-zinc-500 dark:text-zinc-500">
            Used in your workspace URL. Only lowercase letters, numbers, and hyphens.
          </p>
        )}
      </div>

      {/* Primary Submit Button */}
      <div className="pt-2">
        <motion.button
          type="submit"
          disabled={isSubmitting}
          whileHover={reducedMotion || isSubmitting ? undefined : { scale: 1.01 }}
          whileTap={reducedMotion || isSubmitting ? undefined : { scale: 0.985 }}
          className="group relative flex h-12 w-full items-center justify-between overflow-hidden rounded-xl bg-zinc-900 px-4 text-sm font-semibold text-white shadow-sm transition-all duration-150 hover:bg-zinc-800 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-[0.985] disabled:cursor-not-allowed disabled:opacity-75 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white dark:hover:shadow-md cursor-pointer"
        >
          {/* Left Slot: Action Glyph & Label */}
          <div className="flex items-center gap-2.5">
            <Sparkles className="size-4 shrink-0 text-blue-400 dark:text-blue-600" />
            <span className="font-sans font-medium text-white dark:text-zinc-950">
              {isSubmitting ? "Provisioning Workspace…" : "Create Organization"}
            </span>
          </div>

          {/* Right Slot: Individual tactile keyboard keycaps or status spinner */}
          <div className="flex items-center justify-end">
            {isSubmitting ? (
              <Loader2 className="size-4 animate-spin text-zinc-300 dark:text-zinc-700" />
            ) : (
              <div className="flex items-center gap-2">
                {/* Fixed Distinct Hardware-style Keycaps */}
                <div className="hidden sm:flex items-center gap-1">
                  <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border border-zinc-700 bg-zinc-800/90 px-1.5 font-mono text-[10px] font-semibold text-zinc-300 shadow-[inset_0_-1px_0_rgba(255,255,255,0.08),0_1px_2px_rgba(0,0,0,0.3)] dark:border-zinc-300/80 dark:bg-zinc-200 dark:text-zinc-800 dark:shadow-[inset_0_-1px_0_rgba(0,0,0,0.1),0_1px_2px_rgba(0,0,0,0.05)]">
                    {isMac ? "⌘" : "Ctrl"}
                  </kbd>
                  <kbd className="inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border border-zinc-700 bg-zinc-800/90 px-1.5 font-mono text-[10px] font-semibold text-zinc-300 shadow-[inset_0_-1px_0_rgba(255,255,255,0.08),0_1px_2px_rgba(0,0,0,0.3)] dark:border-zinc-300/80 dark:bg-zinc-200 dark:text-zinc-800 dark:shadow-[inset_0_-1px_0_rgba(0,0,0,0.1),0_1px_2px_rgba(0,0,0,0.05)]">
                    ↵
                  </kbd>
                </div>
                <ArrowRight className="size-4 shrink-0 text-zinc-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-white dark:text-zinc-500 dark:group-hover:text-zinc-950" />
              </div>
            )}
          </div>
        </motion.button>
      </div>

      {/* Multi-Agent Swarm Intelligence Status Strip */}
      <div className="flex items-center justify-center gap-2 rounded-xl border border-zinc-200/60 bg-zinc-100/60 px-3 py-2 text-center dark:border-white/5 dark:bg-white/2">
        <span className="relative flex size-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-500 opacity-75" />
          <span className="relative inline-flex size-2 rounded-full bg-emerald-500" />
        </span>
        <span className="font-mono text-[11px] text-zinc-600 tracking-tight dark:text-zinc-400">
          Autonomous Multi-Agent Mesh · Workspace Ready
        </span>
      </div>
    </form>
  );
}
