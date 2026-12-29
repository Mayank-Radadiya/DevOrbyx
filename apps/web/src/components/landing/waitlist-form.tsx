"use client";

import { useId, useState, type ComponentProps } from "react";
import { useForm, type UseFormRegisterReturn } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import type { z } from "zod";
import { CheckCircle2 } from "lucide-react";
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

interface WaitlistLayoutProps {
  className?: string;
  inputClassName?: string;
  compact?: boolean;
}

interface WaitlistFormProps extends WaitlistLayoutProps {
  source?: WaitlistSource;
}

interface WaitlistFormViewProps extends WaitlistLayoutProps {
  done?: boolean;
  busy?: boolean;
  fieldError?: string;
  serverError?: string | null;
  defaultEmail?: string;
  emailField?: UseFormRegisterReturn<"email">;
  websiteField?: UseFormRegisterReturn<"website">;
  onSubmit?: ComponentProps<"form">["onSubmit"];
}

/** Displays the waitlist form or its receipt with their associated feedback. */
export function WaitlistFormView({
  className,
  inputClassName,
  compact = false,
  done = false,
  busy = false,
  fieldError,
  serverError,
  defaultEmail,
  emailField,
  websiteField,
  onSubmit,
}: WaitlistFormViewProps) {
  const emailErrorId = useId();

  return (
    <div className={cn("w-full max-w-md", className)}>
      {!done && (
        <form
          data-testid="waitlist-form"
          onSubmit={onSubmit ?? ((event) => event.preventDefault())}
          noValidate
        >
          <div className={cn("flex gap-2", !compact && "flex-col sm:flex-row")}>
            <Input
              type="email"
              name="email"
              size="lg"
              aria-label="Email address"
              placeholder="you@company.com"
              autoComplete="email"
              spellCheck={false}
              disabled={busy}
              defaultValue={defaultEmail}
              aria-invalid={Boolean(fieldError)}
              aria-describedby={fieldError ? emailErrorId : undefined}
              className={cn("min-h-11 min-w-0 flex-1 items-center", inputClassName)}
              {...emailField}
            />
            <Button
              type="submit"
              variant={compact ? "outline" : "default"}
              size="lg"
              loading={busy}
              className="min-h-11 text-ui"
            >
              Join waitlist
            </Button>
          </div>
          {/* Honeypot stays in the submission payload and out of the tab order. */}
          <input
            type="text"
            tabIndex={-1}
            autoComplete="off"
            aria-hidden="true"
            className="absolute! h-px w-px overflow-hidden opacity-0"
            {...websiteField}
          />
          {fieldError && (
            <p id={emailErrorId} role="alert" className="mt-2 text-caption font-medium text-danger">
              {fieldError}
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
        {busy && <p className="sr-only">Joining waitlist…</p>}
        {done && (
          <p
            data-testid="waitlist-success"
            className="flex min-h-11 items-center gap-2 text-ui text-success"
          >
            <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
            {WAITLIST_SUCCESS_MESSAGE}
          </p>
        )}
      </div>
    </div>
  );
}

/** Submits an email to the waitlist using the source for its placement. */
export function WaitlistForm({ source = "hero_banner", ...layout }: WaitlistFormProps) {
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
    <WaitlistFormView
      {...layout}
      done={done}
      busy={isSubmitting}
      fieldError={errors.email?.message}
      serverError={serverError}
      emailField={register("email")}
      websiteField={register("website")}
      onSubmit={handleSubmit(onSubmit)}
    />
  );
}
