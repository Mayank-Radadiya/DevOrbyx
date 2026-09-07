"use client";

import { useState } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Loader2 } from "lucide-react";
import { InstallGitHubAppButton } from "@/components/orgs/install-github-app-button";
import { Button } from "@/components/ui/button";
import { toastManager } from "@/components/ui/toast";
import { analytics } from "@/lib/analytics/client";
import type { WizardOrg } from "./wizard";

interface StepGithubProps {
  org: WizardOrg;
  githubAppSlug?: string;
  onNext: () => void;
  onBack: () => void;
}

/**
 * Wizard Step 2: Connect Codebase (Task 170).
 * Embeds the Task 169 InstallGitHubAppButton (cookie-based org context).
 * Sets the onboarding-return cookie so /api/github/setup redirects back to
 * Step 3 after a successful install. "I've installed it" re-checks the org
 * record before advancing, so refresh mid-install never loses progress.
 */
export function StepGithub({ org, githubAppSlug, onNext, onBack }: StepGithubProps) {
  const [checking, setChecking] = useState(false);

  const markOnboardingReturn = () => {
    if (typeof document !== "undefined") {
      document.cookie = `devorbit_onboarding_flow=1; path=/; max-age=3600; SameSite=Lax`;
    }
  };

  const handleAdvance = () => {
    analytics.track("github_connected", { org_id: org.id, connected: true, repo_count: 1 });
    onNext();
  };

  const handleCheckConnection = async () => {
    setChecking(true);
    try {
      const res = await fetch("/api/orgs", { method: "GET" });
      if (!res.ok) throw new Error("lookup failed");
      const orgs: Array<{ id: string; githubInstallationId?: string | null }> = await res.json();
      const current = orgs.find((o) => o.id === org.id);
      if (current?.githubInstallationId) {
        handleAdvance();
      } else {
        toastManager.add({
          title: "Not connected yet",
          description: "Finish the GitHub App installation, then try again.",
          type: "error",
        });
      }
    } catch {
      toastManager.add({
        title: "Check failed",
        description: "Could not verify the GitHub connection. Try again.",
        type: "error",
      });
    } finally {
      setChecking(false);
    }
  };

  return (
    <div className="space-y-6" data-testid="step-github">
      <div>
        <h2 className="text-lg font-semibold">Connect your codebase</h2>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Install the DevOrbit GitHub App on <span className="font-medium">{org.name}</span> to
          enable AST indexing and automated PR reviews.
        </p>
      </div>

      <div className="rounded-2xl border border-dashed border-zinc-300 p-6 text-center dark:border-white/15">
        <div onClick={markOnboardingReturn}>
          <InstallGitHubAppButton
            orgId={org.id}
            appSlug={githubAppSlug || "devorbit-ai"}
            size="lg"
            data-testid="wizard-install-github-btn"
          />
        </div>
        <p className="mt-3 text-[11px] text-zinc-500 dark:text-zinc-500">
          You&apos;ll return here automatically after installing.
        </p>
      </div>

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Button variant="outline" onClick={onBack} data-testid="step-github-back-btn">
          <ArrowLeft className="size-4" />
          Back
        </Button>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Button
            variant="ghost"
            onClick={handleCheckConnection}
            disabled={checking}
            data-testid="step-github-check-btn"
          >
            {checking ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Checking…
              </>
            ) : (
              <>
                <CheckCircle2 className="size-4" />
                I&apos;ve installed it
              </>
            )}
          </Button>
          <Button onClick={handleAdvance} data-testid="step-github-continue-btn">
            Continue
            <ArrowRight className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
