"use client";

import React from "react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { Building2, X } from "lucide-react";
import type { OrgRole } from "@/db";
import { OnboardingProvider, useOnboarding, type OnboardingOrg } from "./onboarding-context";
import { OnboardingStepper } from "./onboarding-stepper";
import { StepWelcome } from "./step-welcome";
import { StepActivateRepo } from "./step-activate-repo";
import { StepFirstInteraction } from "./step-first-interaction";
import { StepFinish } from "./step-finish";
import { ThemeToggle } from "@/components/motion/theme-toggle";

const EASE_OUT_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1];

function OnboardingContent() {
  const { currentStep, org, skipOnboarding, isCompleting } = useOnboarding();
  const reducedMotion = useReducedMotion();

  return (
    <div className="min-h-svh bg-bg text-text" data-testid="onboarding-flow-container">
      <div className="mx-auto max-w-4xl space-y-4 px-4 py-6 sm:px-6 sm:py-8">
        {/* Top Control Bar */}
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: EASE_OUT_EXPO }}
          className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-hairline pb-2"
        >
          {/* Breadcrumbs */}
          <nav
            aria-label="Breadcrumb"
            className="flex min-w-0 items-center gap-2 text-caption text-text-muted"
          >
            <div className="flex min-w-0 items-center gap-1.5 text-text">
              <Building2 aria-hidden="true" className="size-4 shrink-0" />
              <span className="min-w-0 truncate" title={org.name}>
                {org.name}
              </span>
            </div>
            <span aria-hidden="true">/</span>
            <span className="shrink-0">Getting Started</span>
          </nav>

          {/* Right actions: Skip + Theme Toggle */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={skipOnboarding}
              disabled={isCompleting}
              className="inline-flex min-h-(--target) items-center gap-2 rounded-md px-2 text-caption font-medium text-text-muted hover:bg-surface-hover hover:text-text disabled:opacity-60"
              data-testid="header-skip-onboarding-btn"
            >
              <span>Skip Onboarding</span>
              <X aria-hidden="true" className="size-4" />
            </button>

            <ThemeToggle />
          </div>
        </motion.div>

        {/* Stepper Progress Bar */}
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, delay: 0.05, ease: EASE_OUT_EXPO }}
        >
          <OnboardingStepper />
        </motion.div>

        {/* Animated Step Panels */}
        <div className="relative">
          <AnimatePresence mode="wait">
            {currentStep === 1 && (
              <motion.div
                key="step-1"
                initial={reducedMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.3, ease: EASE_OUT_EXPO }}
              >
                <StepWelcome />
              </motion.div>
            )}

            {currentStep === 2 && (
              <motion.div
                key="step-2"
                initial={reducedMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.3, ease: EASE_OUT_EXPO }}
              >
                <StepActivateRepo />
              </motion.div>
            )}

            {currentStep === 3 && (
              <motion.div
                key="step-3"
                initial={reducedMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.3, ease: EASE_OUT_EXPO }}
              >
                <StepFirstInteraction />
              </motion.div>
            )}

            {currentStep === 4 && (
              <motion.div
                key="step-4"
                initial={reducedMotion ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.3, ease: EASE_OUT_EXPO }}
              >
                <StepFinish />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

export interface OnboardingViewProps {
  org: OnboardingOrg;
  userRole: OrgRole;
  initialStep?: number;
  githubAppSlug?: string;
}

export function OnboardingView({
  org,
  userRole,
  initialStep = 1,
  githubAppSlug,
}: OnboardingViewProps) {
  return (
    <OnboardingProvider
      org={org}
      currentUserRole={userRole}
      initialStep={initialStep}
      githubAppSlug={githubAppSlug}
    >
      <OnboardingContent />
    </OnboardingProvider>
  );
}
