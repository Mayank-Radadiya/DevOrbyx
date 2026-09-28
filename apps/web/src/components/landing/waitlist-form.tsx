"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { ArrowRight, CheckCircle2, Loader2 } from "lucide-react";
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

export function WaitlistForm({
  source = "hero_banner",
  className,
  inputClassName,
  compact = false,
}: WaitlistFormProps) {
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

  if (done) {
    return (
      <p
        data-testid="waitlist-success"
        className={cn("flex items-center gap-2 text-sm", className)}
      >
        <CheckCircle2 className="size-4 shrink-0 text-emerald-500" />
        {WAITLIST_SUCCESS_MESSAGE}
      </p>
    );
  }

  return (
    <form
      data-testid="waitlist-form"
      onSubmit={handleSubmit(onSubmit)}
      className={cn("w-full max-w-md", className)}
      noValidate
    >
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input
          type="email"
          placeholder="you@company.com"
          autoComplete="email"
          disabled={isSubmitting}
          aria-invalid={Boolean(errors.email)}
          className={cn(compact ? "h-9" : "h-11", "flex-1", inputClassName)}
          {...register("email")}
        />
        <Button
          type="submit"
          disabled={isSubmitting}
          className={cn(compact ? "size-9 shrink-0 rounded-full" : "h-11 gap-1.5 px-5")}
        >
          {isSubmitting ? (
            <Loader2 className="size-4 animate-spin" />
          ) : compact ? (
            <>
              <span className="sr-only">Join waitlist</span>
              <ArrowRight className="size-4" aria-hidden />
            </>
          ) : (
            <>
              Join waitlist
              <ArrowRight className="size-4" />
            </>
          )}
        </Button>
      </div>
      {/* Honeypot: visually hidden from humans, traps bots */}
      <input
        type="text"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
        className="absolute! h-px w-px overflow-hidden opacity-0"
        {...register("website")}
      />
      {errors.email && (
        <p className="mt-1.5 text-xs font-medium text-red-500">{errors.email.message}</p>
      )}
      {serverError && <p className="mt-1.5 text-xs font-medium text-red-500">{serverError}</p>}
    </form>
  );
}
