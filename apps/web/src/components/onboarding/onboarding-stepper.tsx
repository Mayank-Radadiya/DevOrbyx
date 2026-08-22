"use client";

import React from "react";
import { Check, Sparkles, FolderGit2, Bot, Rocket } from "lucide-react";
import { useOnboarding } from "./onboarding-context";
import { cn } from "@/lib/utils";

const STEPS = [
  {
    number: 1,
    title: "Welcome",
    description: "Project Brain value prop",
    icon: Sparkles,
  },
  {
    number: 2,
    title: "Activate Repo",
    description: "Connect codebase",
    icon: FolderGit2,
  },
  {
    number: 3,
    title: "First AI Interaction",
    description: "Ask or review PRs",
    icon: Bot,
  },
  {
    number: 4,
    title: "Launch",
    description: "Ready for development",
    icon: Rocket,
  },
];

export function OnboardingStepper({ className }: { className?: string }) {
  const { currentStep, goToStep, activeRepos } = useOnboarding();

  return (
    <div className={cn("w-full py-4", className)} data-testid="onboarding-stepper">
      <nav aria-label="Onboarding Progress" className="mx-auto max-w-3xl">
        <ol className="flex items-center justify-between gap-2">
          {STEPS.map((step, idx) => {
            const isCompleted =
              currentStep > step.number ||
              (step.number === 2 && activeRepos.length > 0 && currentStep > 2);
            const isActive = currentStep === step.number;
            const isPending = currentStep < step.number;
            const isClickable = step.number < currentStep;

            return (
              <li
                key={step.number}
                className={cn(
                  "relative flex flex-1 items-center",
                  idx === STEPS.length - 1 ? "flex-none sm:flex-1" : ""
                )}
              >
                <button
                  type="button"
                  disabled={!isClickable}
                  onClick={() => isClickable && goToStep(step.number)}
                  className={cn(
                    "group flex items-center gap-3 text-left transition-all duration-200 outline-none rounded-lg focus-visible:ring-2 focus-visible:ring-blue-500",
                    isClickable ? "cursor-pointer hover:opacity-80" : "cursor-default"
                  )}
                  aria-current={isActive ? "step" : undefined}
                >
                  {/* Step Indicator Node */}
                  <div
                    className={cn(
                      "relative flex size-9 shrink-0 items-center justify-center rounded-xl font-mono text-xs font-semibold transition-all duration-300",
                      isCompleted &&
                        "border border-emerald-500/50 bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400 shadow-[0_0_12px_rgba(16,185,129,0.25)]",
                      isActive &&
                        "border border-blue-500 bg-blue-500 text-white shadow-[0_0_16px_rgba(59,130,246,0.4)] ring-4 ring-blue-500/20",
                      isPending &&
                        "border border-zinc-200 bg-zinc-100 text-zinc-400 dark:border-white/10 dark:bg-white/5 dark:text-zinc-500"
                    )}
                  >
                    {isCompleted ? (
                      <Check className="size-4 stroke-[2.5]" />
                    ) : (
                      <span>{step.number}</span>
                    )}
                  </div>

                  {/* Step Label (Hidden on small screens, visible on md+) */}
                  <div className="hidden sm:flex flex-col min-w-0">
                    <span
                      className={cn(
                        "text-xs font-semibold tracking-tight transition-colors leading-tight",
                        isActive && "text-zinc-900 dark:text-zinc-100",
                        isCompleted && "text-zinc-700 dark:text-zinc-300",
                        isPending && "text-zinc-400 dark:text-zinc-500"
                      )}
                    >
                      {step.title}
                    </span>
                    <span
                      className={cn(
                        "text-[10px] font-mono leading-tight",
                        isActive && "text-blue-600 dark:text-blue-400",
                        isCompleted && "text-emerald-600 dark:text-emerald-400",
                        isPending && "text-zinc-400 dark:text-zinc-600"
                      )}
                    >
                      {step.description}
                    </span>
                  </div>
                </button>

                {/* Connector Bar */}
                {idx < STEPS.length - 1 && (
                  <div
                    className={cn(
                      "ml-3 mr-2 h-0.5 flex-1 transition-colors duration-300",
                      currentStep > step.number
                        ? "bg-linear-to-r from-emerald-500 to-emerald-500/40"
                        : "bg-zinc-200 dark:bg-white/10"
                    )}
                    aria-hidden="true"
                  />
                )}
              </li>
            );
          })}
        </ol>
      </nav>
    </div>
  );
}
