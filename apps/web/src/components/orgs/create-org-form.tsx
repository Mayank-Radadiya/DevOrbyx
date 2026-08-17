"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, ArrowRight, Building2, Globe } from "lucide-react";
import { createOrgSchema, type CreateOrgInput, slugify } from "@/lib/validations/org";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function CreateOrgForm() {
  const router = useRouter();
  const [serverError, setServerError] = useState<string | null>(null);
  const [isSlugManuallyEdited, setIsSlugManuallyEdited] = useState(false);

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

        setServerError(data.error || "Failed to create organization. Please try again.");
        return;
      }

      // Success: redirect to newly created organization workspace
      router.push(`/dashboard/${data.slug}`);
      router.refresh();
    } catch {
      setServerError("A network error occurred. Please check your connection and try again.");
    }
  };

  return (
    <form onSubmit={handleSubmit(onSubmit)} className="space-y-6" noValidate>
      {serverError && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-3.5 text-destructive text-sm"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <div className="flex-1 leading-tight">{serverError}</div>
        </div>
      )}

      {/* Organization Name Field */}
      <div className="space-y-2">
        <Label htmlFor="org-name" className="flex items-center gap-1.5 font-medium text-sm">
          <Building2 className="size-4 text-muted-foreground" />
          Organization Name
        </Label>
        <Input
          id="org-name"
          placeholder="e.g. Acme Corporation"
          disabled={isSubmitting}
          aria-invalid={Boolean(errors.name)}
          aria-describedby={errors.name ? "org-name-error" : "org-name-desc"}
          {...register("name", {
            onChange: handleNameChange,
          })}
        />
        {errors.name ? (
          <p id="org-name-error" className="text-destructive text-xs font-medium">
            {errors.name.message}
          </p>
        ) : (
          <p id="org-name-desc" className="text-muted-foreground text-xs">
            The display name of your organization or engineering team.
          </p>
        )}
      </div>

      {/* Organization Slug Field */}
      <div className="space-y-2">
        <Label htmlFor="org-slug" className="flex items-center gap-1.5 font-medium text-sm">
          <Globe className="size-4 text-muted-foreground" />
          Workspace URL Slug
        </Label>
        <div className="flex items-center rounded-lg border border-input bg-background shadow-xs/5 focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/24">
          <span className="hidden select-none px-3 text-muted-foreground text-xs sm:inline-block border-r border-input bg-muted/30 py-2">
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
            className="h-8.5 w-full min-w-0 bg-transparent px-3 text-foreground text-sm outline-none placeholder:text-muted-foreground/72 disabled:opacity-64"
            onChange={handleSlugChange}
          />
        </div>
        {errors.slug ? (
          <p id="org-slug-error" className="text-destructive text-xs font-medium">
            {errors.slug.message}
          </p>
        ) : (
          <p id="org-slug-desc" className="text-muted-foreground text-xs">
            Used in your workspace URL. Only lowercase letters, numbers, and hyphens.
          </p>
        )}
      </div>

      {/* Submit Button */}
      <Button
        type="submit"
        loading={isSubmitting}
        disabled={isSubmitting}
        size="lg"
        className="w-full gap-2 font-medium"
      >
        <span>Create Organization</span>
        <ArrowRight className="size-4" />
      </Button>
    </form>
  );
}
