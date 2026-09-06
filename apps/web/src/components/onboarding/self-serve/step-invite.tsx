"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Loader2, MailPlus, PartyPopper, SkipForward } from "lucide-react";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toastManager } from "@/components/ui/toast";
import type { WizardOrg } from "./wizard";

interface StepInviteProps {
  org: WizardOrg;
  onBack: () => void;
}

const emailSchema = z.string().trim().email();

/**
 * Wizard Step 4: Invite Team (Task 170).
 * Reuses the real POST /api/orgs/[orgId]/invites endpoint (creator is owner,
 * so `withRole('maintainer')` passes; email sending stubs itself in dev/test
 * per lib/email.ts). One invite per address with role `contributor`.
 * Fully optional — Skip / Launch Dashboard both land in the workspace.
 */
export function StepInvite({ org, onBack }: StepInviteProps) {
  const router = useRouter();
  const [raw, setRaw] = useState("");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<string[]>([]);
  const [errors, setErrors] = useState<string[]>([]);

  const dashboardUrl = `/dashboard/${org.slug}`;

  const handleFinishOnboarding = () => {
    try {
      if (typeof window !== "undefined" && window.sessionStorage) {
        window.sessionStorage.setItem(
          "devorbit_onboarding_completed",
          JSON.stringify({ org_id: org.id })
        );
      }
    } catch {
      // Storage access may be restricted
    }
    router.push(`${dashboardUrl}?onboarding=completed`);
  };

  const handleSend = async () => {
    if (sending) return;
    const candidates = raw
      .split(/[\n,;]+/)
      .map((e) => e.trim().toLowerCase())
      .filter(Boolean);
    const unique = [...new Set(candidates)];

    if (unique.length === 0) {
      toastManager.add({
        title: "No emails entered",
        description: "Add at least one email address, or skip this step.",
        type: "error",
      });
      return;
    }

    const invalid = unique.filter((e) => !emailSchema.safeParse(e).success);
    if (invalid.length > 0) {
      setErrors(invalid);
      setSent([]);
      return;
    }
    setErrors([]);

    setSending(true);
    const ok: string[] = [];
    const failed: string[] = [];
    for (const email of unique) {
      try {
        const res = await fetch(`/api/orgs/${org.id}/invites`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email, role: "contributor" }),
        });
        if (res.ok) ok.push(email);
        else failed.push(email);
      } catch {
        failed.push(email);
      }
    }
    setSending(false);
    setSent(ok);
    setErrors(failed);
    if (ok.length > 0 && failed.length === 0) {
      toastManager.add({
        title: "Invites sent",
        description: `${ok.length} teammate${ok.length === 1 ? "" : "s"} invited to ${org.name}.`,
        type: "success",
      });
    } else if (failed.length > 0) {
      toastManager.add({
        title: "Some invites failed",
        description: `${failed.length} invite${failed.length === 1 ? "" : "s"} could not be sent. Try again.`,
        type: "error",
      });
    }
  };

  const done = sent.length > 0 && errors.length === 0;

  return (
    <div className="space-y-6" data-testid="step-invite">
      <div>
        <h2 className="text-lg font-semibold">Invite your team</h2>
        <p className="mt-1 text-sm text-zinc-500 dark:text-zinc-400">
          Optional — add teammates now as contributors, or skip and invite them later from settings.
        </p>
      </div>

      {done ? (
        <div className="space-y-4 text-center" data-testid="step-invite-success">
          <div className="mx-auto flex size-12 items-center justify-center rounded-2xl border border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
            <PartyPopper className="size-6" />
          </div>
          <p className="text-sm text-zinc-600 dark:text-zinc-300">
            Invited {sent.length} teammate{sent.length === 1 ? "" : "s"}. You&apos;re all set!
          </p>
          <Button onClick={handleFinishOnboarding} data-testid="step-invite-launch-btn">
            Launch Dashboard
          </Button>
        </div>
      ) : (
        <>
          <div className="space-y-2">
            <label
              htmlFor="wizard-invite-emails"
              className="flex items-center gap-1.5 text-xs font-medium text-zinc-700 dark:text-zinc-300"
            >
              <MailPlus className="size-3.5 text-zinc-400" />
              Email addresses
            </label>
            <Textarea
              id="wizard-invite-emails"
              placeholder={"teammate@company.com\nfounder@company.com"}
              value={raw}
              onChange={(e) => setRaw(e.target.value)}
              disabled={sending}
              rows={4}
              data-testid="step-invite-emails-input"
            />
            <p className="text-[11px] text-zinc-500">
              Separate multiple addresses with commas or new lines.
            </p>
            {errors.length > 0 && (
              <p className="text-xs font-medium text-red-500" data-testid="step-invite-error">
                Could not invite: {errors.join(", ")}
              </p>
            )}
            {sent.length > 0 && (
              <p className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                Invited: {sent.join(", ")}
              </p>
            )}
          </div>

          <div className="flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Button
              variant="outline"
              onClick={onBack}
              disabled={sending}
              data-testid="step-invite-back-btn"
            >
              <ArrowLeft className="size-4" />
              Back
            </Button>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Button
                variant="ghost"
                onClick={handleFinishOnboarding}
                disabled={sending}
                data-testid="step-invite-skip-btn"
              >
                <SkipForward className="size-4" />
                Skip for now
              </Button>
              <Button onClick={handleSend} disabled={sending} data-testid="step-invite-send-btn">
                {sending ? (
                  <>
                    <Loader2 className="size-4 animate-spin" />
                    Sending…
                  </>
                ) : (
                  <>
                    <MailPlus className="size-4" />
                    Send invites
                  </>
                )}
              </Button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
