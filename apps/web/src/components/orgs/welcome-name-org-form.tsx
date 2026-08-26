"use client";

import { useState } from "react";
import { ArrowRight, Building2, Loader2, Sparkles } from "lucide-react";
import { updateOrgSchema } from "@/lib/validations/org";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { toastManager } from "@/components/ui/toast";

interface WelcomeNameOrgFormProps {
  orgId: string;
  orgSlug: string;
  initialName: string;
  canManage?: boolean;
}

export function WelcomeNameOrgForm({
  orgId,
  orgSlug,
  initialName,
  canManage = true,
}: WelcomeNameOrgFormProps) {
  const [isSaving, setIsSaving] = useState(false);
  const [name, setName] = useState(initialName);
  const [validationError, setValidationError] = useState<string | null>(null);
  const continueUrl = `/dashboard/${orgSlug}/repos/connect`;

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    const parsed = updateOrgSchema.safeParse({ name });
    if (!parsed.success) {
      setValidationError(
        parsed.error.flatten().fieldErrors.name?.[0] ?? "Invalid organization name"
      );
      return;
    }

    setIsSaving(true);
    try {
      const res = await fetch(`/api/orgs/${orgId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: parsed.data.name }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => null);
        toastManager.add({
          title: "Rename Failed",
          description: data?.error || "Could not rename the organization.",
          type: "error",
        });
        setIsSaving(false);
        return;
      }

      window.location.assign(continueUrl);
    } catch {
      toastManager.add({
        title: "Network Error",
        description: "Could not rename the organization. Check your connection.",
        type: "error",
      });
      setIsSaving(false);
    }
  };

  return (
    <form onSubmit={onSubmit} className="space-y-6 select-none" noValidate>
      <div className="flex items-center gap-2 rounded-full border border-blue-500/30 bg-blue-500/10 px-3.5 py-1 text-xs font-semibold text-blue-600 shadow-xs w-fit dark:text-blue-400">
        <Sparkles className="size-3.5" />
        <span>GitHub App Installed</span>
      </div>

      <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
        Name your organization
      </h1>

      <p className="text-sm text-zinc-600 dark:text-zinc-400 max-w-md leading-relaxed">
        We provisioned a workspace for your GitHub installation. Give it a recognizable name — you
        can change it later in organization settings.
      </p>

      <div className="space-y-2">
        <label
          htmlFor="org-name"
          className="flex items-center gap-1.5 font-sans text-xs font-medium text-zinc-700 dark:text-zinc-300"
        >
          <Building2 className="size-3.5 text-zinc-400 dark:text-zinc-500" />
          Organization Name
        </label>
        <Input
          id="org-name"
          name="org-name"
          type="text"
          size="lg"
          value={name}
          disabled={!canManage || isSaving}
          aria-invalid={Boolean(validationError)}
          aria-describedby={validationError ? "org-name-error" : undefined}
          className="h-11 rounded-xl sm:h-11"
          onChange={(ev: React.ChangeEvent<HTMLInputElement>) => setName(ev.target.value)}
        />
        {validationError && (
          <p id="org-name-error" className="text-xs font-medium text-red-500 dark:text-red-400">
            {validationError}
          </p>
        )}
      </div>

      <div className="flex flex-col sm:flex-row items-center gap-3">
        <Button
          type="submit"
          size="lg"
          disabled={!canManage || isSaving}
          className="w-full sm:w-auto gap-2 bg-zinc-900 font-semibold text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white h-11 px-6"
        >
          {isSaving ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              <span>Saving…</span>
            </>
          ) : (
            <>
              <span>Continue</span>
              <ArrowRight className="size-4" />
            </>
          )}
        </Button>

        <a
          href={continueUrl}
          className="text-xs font-medium text-zinc-500 transition-colors hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100"
          data-testid="skip-naming-link"
        >
          Skip for now
        </a>
      </div>
    </form>
  );
}
