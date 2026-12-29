"use client";

import { Check } from "lucide-react";
import { useOnboarding } from "./onboarding-context";
import { cn } from "@/lib/utils";

const steps = ["Welcome", "Activate Repo", "First AI Interaction", "Launch"] as const;

/** Shows workspace setup progress and allows returning to completed steps. */
export function OnboardingStepper({ className }: { className?: string }) {
  const { currentStep, goToStep } = useOnboarding();

  return (
    <nav
      aria-label="Onboarding Progress"
      className={cn("border-b border-hairline pb-2", className)}
      data-testid="onboarding-stepper"
    >
      <ol className="grid grid-cols-4 gap-2">
        {steps.map((label, index) => {
          const step = index + 1;
          const completed = step < currentStep;
          const current = step === currentStep;

          return (
            <li key={label} className="min-w-0">
              <button
                type="button"
                disabled={!completed}
                onClick={() => goToStep(step)}
                aria-current={current ? "step" : undefined}
                className={cn(
                  "flex min-h-(--target) w-full min-w-0 flex-col items-start gap-1.5 rounded-md px-1.5 py-2 text-start text-meta sm:flex-row sm:items-center sm:text-caption",
                  completed && "hover:bg-surface-hover",
                  current ? "font-medium text-primary" : "text-text-muted"
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "grid size-7 shrink-0 place-items-center rounded-full border tabular-nums",
                    current
                      ? "border-primary bg-primary text-primary-foreground forced-colors:border-[Highlight]"
                      : completed
                        ? "border-hairline bg-tint-success text-success"
                        : "border-hairline bg-surface"
                  )}
                >
                  {completed ? <Check className="size-4" /> : step}
                </span>
                <span>{label}</span>
                {completed && <span className="sr-only">Completed</span>}
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
