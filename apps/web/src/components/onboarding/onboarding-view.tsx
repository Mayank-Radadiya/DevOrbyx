"use client";

import React from "react";
import { motion, AnimatePresence, useReducedMotion } from "motion/react";
import { Building2, Sparkles, X } from "lucide-react";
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
    <div
      className="relative min-h-screen bg-zinc-50 text-foreground selection:bg-blue-500/20 selection:text-blue-900 transition-colors duration-300 dark:bg-[#050506] dark:selection:text-blue-200"
      data-testid="onboarding-flow-container"
    >
      {/* Background Radiance & Depth Gradients */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-0 bg-[radial-gradient(ellipse_80%_60%_at_50%_0%,rgba(248,249,250,0.6)_0%,rgba(228,231,236,0.92)_100%)] dark:bg-[radial-gradient(ellipse_80%_60%_at_50%_0%,rgba(14,16,25,0.4)_0%,rgba(5,5,6,0.95)_100%)]"
      />

      <div className="relative z-10 mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-8 space-y-6">
        {/* Top Control Bar */}
        <motion.div
          initial={reducedMotion ? false : { opacity: 0, y: -6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: EASE_OUT_EXPO }}
          className="flex items-center justify-between gap-3"
        >
          {/* Breadcrumbs */}
          <nav
            aria-label="Breadcrumb"
            className="inline-flex items-center gap-2 rounded-full border border-zinc-200/80 bg-white/80 px-3.5 py-1.5 text-xs font-medium text-zinc-600 shadow-xs backdrop-blur-xl dark:border-white/8 dark:bg-[#0a0b10]/80 dark:text-zinc-400"
          >
            <div className="flex items-center gap-1.5 text-zinc-700 dark:text-zinc-300">
              <Building2 className="size-3.5 text-blue-500" />
              <span>{org.name}</span>
            </div>
            <span className="text-zinc-300 dark:text-zinc-700">/</span>
            <span className="flex items-center gap-1 text-zinc-900 dark:text-zinc-100 font-semibold">
              <Sparkles className="size-3 text-blue-500" />
              <span>Getting Started</span>
            </span>
          </nav>

          {/* Right actions: Skip + Theme Toggle */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={skipOnboarding}
              disabled={isCompleting}
              className="inline-flex items-center gap-1 rounded-full border border-zinc-200/80 bg-white/80 px-3 py-1 text-xs font-medium text-zinc-600 shadow-xs backdrop-blur-xl hover:border-zinc-300 hover:text-zinc-900 dark:border-white/8 dark:bg-[#0a0b10]/80 dark:text-zinc-400 dark:hover:border-white/15 dark:hover:text-zinc-200 transition-all cursor-pointer"
              data-testid="header-skip-onboarding-btn"
            >
              <span>Skip Onboarding</span>
              <X className="size-3 opacity-60" />
            </button>

            <ThemeToggle
              className="flex size-8 items-center justify-center rounded-xl border border-zinc-200/80 bg-white/80 text-zinc-600 shadow-xs backdrop-blur-xl hover:border-zinc-300 hover:text-zinc-900 dark:border-white/8 dark:bg-[#0a0b10]/80 dark:text-zinc-400 dark:hover:border-white/20 dark:hover:text-zinc-200 transition-all"
              iconClassName="size-3.5"
              variant="circle-blur"
            />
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
