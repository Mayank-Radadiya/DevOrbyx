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
}

const STEPS = ["Create organization", "Connect codebase", "Select plan", "Invite team"] as const;

/**
 * Self-serve onboarding wizard shell (Task 170).
 * Step state lives in the URL (?step=&orgId=) so refresh never loses progress;
 * the server page clamps ?step= to what the org's DB state allows.
 */
export function OnboardingWizard({ initialStep, org: initialOrg }: OnboardingWizardProps) {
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
      className="flex min-h-svh w-full flex-col items-center bg-bg px-4 py-8 text-text sm:px-6 sm:py-12"
      data-testid="self-serve-onboarding"
    >
      <div className="w-full min-w-0 max-w-2xl space-y-6">
        <div className="space-y-2">
          <span className="flex max-w-full min-w-0 items-center gap-2 text-caption font-medium text-text-muted">
            <Building2 aria-hidden="true" className="size-4 shrink-0" />
            {org ? (
              <span className="min-w-0 truncate" title={org.name} data-testid="wizard-org-name">
                {org.name}
              </span>
            ) : (
              <span>Get started</span>
            )}
          </span>
          <h1 className="text-display font-medium tracking-display">Set up your workspace</h1>
        </div>

        <ol
          className="grid grid-cols-4 gap-2 border-y border-hairline py-3"
          aria-label="Onboarding progress"
          data-testid="wizard-stepper"
        >
          {STEPS.map((label, i) => {
            const n = i + 1;
            const active = n === step;
            const done = n < step;
            return (
              <li key={label} className="flex min-w-0 flex-col gap-1.5 sm:flex-row sm:items-center">
                <span
                  className={cn(
                    "flex size-7 shrink-0 items-center justify-center rounded-full border text-caption font-medium tabular-nums",
                    done && "border-hairline bg-tint-success text-success",
                    active &&
                      "border-primary bg-primary text-primary-foreground forced-colors:border-[Highlight]",
                    !done && !active && "border-hairline text-text-muted"
                  )}
                  aria-current={active ? "step" : undefined}
                  data-testid={`wizard-step-${n}`}
                  data-state={done ? "done" : active ? "active" : "todo"}
                >
                  {n}
                </span>
                <span
                  className={cn(
                    "text-meta font-medium sm:text-caption",
                    active ? "text-primary" : "text-text-muted"
                  )}
                >
                  {label}
                </span>
              </li>
            );
          })}
        </ol>

        <div className="rounded-xl border border-hairline bg-panel p-4 sm:p-8">
          {step === 1 && <StepOrg initialOrg={org} onOrgCreated={handleOrgCreated} />}
          {step === 2 && org && (
            <StepGithub org={org} onNext={() => goToStep(3)} onBack={() => goToStep(1)} />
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
