"use client";

import { useId, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { ArrowRight, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  WAITLIST_SUCCESS_MESSAGE,
  waitlistSubmissionSchema,
  type WaitlistSource,
  type WaitlistSubmissionInput,
} from "@/lib/validations/waitlist";
import { analytics } from "@/lib/analytics/client";

interface WaitlistFormProps {
  source?: WaitlistSource;
  className?: string;
  inputClassName?: string;
  /** Icon-only submit, sized to sit inline beside other CTAs. */
  compact?: boolean;
}

/** Submits an email to the waitlist and reports its validation and request state. */
export function WaitlistForm({
  source = "hero_banner",
  className,
  inputClassName,
  compact = false,
}: WaitlistFormProps) {
  const emailErrorId = useId();
  const [done, setDone] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof waitlistSubmissionSchema>, unknown, WaitlistSubmissionInput>({
    resolver: zodResolver(waitlistSubmissionSchema),
    defaultValues: { email: "", source, website: "" },
  });

  const onSubmit = async (values: WaitlistSubmissionInput) => {
    setServerError(null);
    try {
      const res = await fetch("/api/waitlist", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...values, source }),
      });
      if (res.status === 429) {
        setServerError("Too many attempts. Please try again later.");
        return;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setServerError(data?.error ?? "Something went wrong. Please try again.");
        return;
      }
      setDone(true);
      analytics.track("waitlist_joined", { source: values.source || source });
    } catch {
      setServerError("A network error occurred. Please try again.");
    }
  };

  return (
    <div className={cn("w-full max-w-md", className)}>
      {!done && (
        <form data-testid="waitlist-form" onSubmit={handleSubmit(onSubmit)} noValidate>
          <div className={cn("flex gap-2", !compact && "flex-col sm:flex-row")}>
            <Input
              type="email"
              size="lg"
              aria-label="Email address"
              placeholder="you@company.com"
              autoComplete="email"
              disabled={isSubmitting}
              aria-invalid={Boolean(errors.email)}
              aria-describedby={errors.email ? emailErrorId : undefined}
              className={cn("min-h-11 min-w-0 flex-1 items-center", inputClassName)}
              {...register("email")}
            />
            <Button
              type="submit"
              size={compact ? "icon-xl" : "lg"}
              loading={isSubmitting}
              className="min-h-11 text-ui"
            >
              <span className={compact ? "sr-only" : undefined}>Join waitlist</span>
              <ArrowRight aria-hidden className="size-4" />
            </Button>
          </div>
          {/* Honeypot stays in the submission payload and out of the tab order. */}
          <input
            type="text"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            className="absolute! h-px w-px overflow-hidden opacity-0"
            {...register("website")}
          />
          {errors.email && (
            <p id={emailErrorId} role="alert" className="mt-2 text-caption font-medium text-danger">
              {errors.email.message}
            </p>
          )}
          {serverError && (
            <p role="alert" className="mt-2 text-caption font-medium text-danger">
              {serverError}
            </p>
          )}
        </form>
      )}
      <div role="status">
        {done && (
          <p
            data-testid="waitlist-success"
            className="flex min-h-11 items-center gap-2 text-ui text-success"
          >
            <CheckCircle2 aria-hidden className="size-4 shrink-0" />
            {WAITLIST_SUCCESS_MESSAGE}
          </p>
        )}
      </div>
    </div>
  );
}
