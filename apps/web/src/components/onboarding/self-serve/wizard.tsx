"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Building2 } from "lucide-react";
import { StepOrg } from "./step-org";
import { StepGithub } from "./step-github";
import { StepPlan } from "./step-plan";
import { StepInvite } from "./step-invite";
import { cn } from "@/lib/utils";
import { analytics } from "@/lib/analytics/client";

export interface WizardOrg {
  id: string;
  name: string;
  slug: string;
  githubInstallationId?: string | null;
  onboardingCompleted?: boolean;
}

interface OnboardingWizardProps {
  initialStep: number;
  org: WizardOrg | null;
  githubAppSlug?: string;
}

const STEPS = ["Create organization", "Connect codebase", "Select plan", "Invite team"] as const;

/**
 * Self-serve onboarding wizard shell (Task 170).
 * Step state lives in the URL (?step=&orgId=) so refresh never loses progress;
 * the server page clamps ?step= to what the org's DB state allows.
 */
export function OnboardingWizard({
  initialStep,
  org: initialOrg,
  githubAppSlug,
}: OnboardingWizardProps) {
  const router = useRouter();
  const [step, setStep] = useState<number>(() => Math.max(1, Math.min(4, initialStep || 1)));
  const [org, setOrg] = useState<WizardOrg | null>(initialOrg);
  const startedTrackedRef = useRef(false);

  // Track onboarding_started when landing on step 1
  useEffect(() => {
    if (step === 1 && !startedTrackedRef.current) {
      startedTrackedRef.current = true;
      analytics.track("onboarding_started", { step: 1 });
    }
  }, [step]);

  const goToStep = useCallback(
    (next: number, nextOrg?: WizardOrg | null) => {
      const clamped = Math.max(1, Math.min(4, next));
      const activeOrg = nextOrg !== undefined ? nextOrg : org;
      setStep(clamped);
      const params = new URLSearchParams();
      params.set("step", String(clamped));
      if (activeOrg) params.set("orgId", activeOrg.id);
      router.replace(`/onboarding?${params.toString()}`);
    },
    [org, router]
  );

  const handleOrgCreated = useCallback(
    (created: WizardOrg) => {
      analytics.track("org_created", { org_id: created.id });
      setOrg(created);
      goToStep(2, created);
    },
    [goToStep]
  );

  return (
    <div
      className="relative flex min-h-screen w-full flex-col items-center bg-zinc-50 px-4 py-10 text-foreground transition-colors duration-300 sm:py-14 dark:bg-[#050506]"
      data-testid="self-serve-onboarding"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_80%_60%_at_50%_0%,rgba(248,249,250,0.6)_0%,rgba(228,231,236,0.92)_100%)] dark:bg-[radial-gradient(ellipse_80%_60%_at_50%_0%,rgba(14,16,25,0.4)_0%,rgba(5,5,6,0.95)_100%)]"
      />

      <div className="relative z-10 w-full max-w-2xl space-y-8">
        <div className="flex flex-col items-center gap-2 text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200/80 bg-white/80 px-3.5 py-1.5 text-xs font-medium text-zinc-600 backdrop-blur-xl dark:border-white/8 dark:bg-[#0a0b10]/80 dark:text-zinc-400">
            <Building2 className="size-3.5 text-blue-500" />
            {org ? <span data-testid="wizard-org-name">{org.name}</span> : <span>Get started</span>}
          </span>
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Set up your workspace
          </h1>
        </div>

        <ol
          className="flex items-center justify-center gap-2"
          aria-label="Onboarding progress"
          data-testid="wizard-stepper"
        >
          {STEPS.map((label, i) => {
            const n = i + 1;
            const active = n === step;
            const done = n < step;
            return (
              <li key={label} className="flex items-center gap-2">
                <span
                  className={cn(
                    "flex size-7 items-center justify-center rounded-full border text-xs font-semibold",
                    done &&
                      "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
                    active && "border-blue-500 bg-blue-500 text-white",
                    !done && !active && "border-zinc-300 text-zinc-400 dark:border-white/10"
                  )}
                  aria-current={active ? "step" : undefined}
                  data-testid={`wizard-step-${n}`}
                  data-state={done ? "done" : active ? "active" : "todo"}
                >
                  {n}
                </span>
                <span className="hidden text-xs font-medium text-zinc-500 sm:inline dark:text-zinc-400">
                  {label}
                </span>
                {n < STEPS.length && (
                  <span className="mx-1 h-px w-4 bg-zinc-300 dark:bg-white/10" />
                )}
              </li>
            );
          })}
        </ol>

        <div className="rounded-3xl border border-zinc-200/80 bg-white/90 p-6 shadow-sm backdrop-blur-2xl sm:p-8 dark:border-white/9 dark:bg-[#0a0b10]/95">
          {step === 1 && <StepOrg initialOrg={org} onOrgCreated={handleOrgCreated} />}
          {step === 2 && org && (
            <StepGithub
              org={org}
              githubAppSlug={githubAppSlug}
              onNext={() => goToStep(3)}
              onBack={() => goToStep(1)}
            />
          )}
          {step === 3 && org && (
            <StepPlan org={org} onNext={() => goToStep(4)} onBack={() => goToStep(2)} />
          )}
          {step === 4 && org && <StepInvite org={org} onBack={() => goToStep(3)} />}
        </div>
      </div>
    </div>
  );
}
