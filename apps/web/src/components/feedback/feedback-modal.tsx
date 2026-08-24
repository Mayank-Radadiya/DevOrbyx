"use client";

import React, { useState, useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { Bug, Lightbulb, MessageSquare, CheckCircle2, AlertCircle, HelpCircle } from "lucide-react";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  USER_FEEDBACK_TYPES,
  USER_FEEDBACK_TYPE_LABELS,
  type UserFeedbackType,
} from "@/lib/validations/feedback";
import { cn } from "@/lib/utils";

export interface FeedbackModalProps {
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  trigger?: React.ReactNode;
  defaultType?: UserFeedbackType;
}

const TYPE_ICONS: Record<UserFeedbackType, React.ElementType> = {
  bug: Bug,
  feature_request: Lightbulb,
  general: MessageSquare,
};

const TYPE_DESCRIPTIONS: Record<UserFeedbackType, string> = {
  bug: "Report unexpected behavior, UI glitches, or broken workflows.",
  feature_request: "Suggest new features or improvements to the developer experience.",
  general: "Share thoughts, questions, or general feedback about DevOrbit.",
};

export interface FeedbackSuccessStateProps {
  onClose?: () => void;
}

export function FeedbackSuccessState({ onClose }: FeedbackSuccessStateProps) {
  return (
    <div
      className="flex flex-col items-center justify-center p-6 text-center space-y-4 animate-in fade-in zoom-in-95 duration-200"
      data-testid="feedback-success-state"
    >
      <div className="flex size-14 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-500 ring-8 ring-emerald-500/10">
        <CheckCircle2 className="size-8" />
      </div>
      <div className="space-y-1.5">
        <DialogTitle className="text-xl font-semibold tracking-tight text-foreground">
          Thank you for your feedback!
        </DialogTitle>
        <DialogDescription className="text-sm text-muted-foreground max-w-sm">
          Your message has been sent directly to the engineering team. We appreciate your
          contribution to making DevOrbit better.
        </DialogDescription>
      </div>
      <p className="text-xs text-muted-foreground/80 font-mono">Closing in 3 seconds...</p>
      {onClose && (
        <Button
          variant="outline"
          size="sm"
          onClick={onClose}
          className="mt-2"
          data-testid="feedback-success-close-button"
        >
          Close Now
        </Button>
      )}
    </div>
  );
}

export interface FeedbackFormProps {
  type: UserFeedbackType;
  onTypeChange: (type: UserFeedbackType) => void;
  message: string;
  onMessageChange: (message: string) => void;
  currentUrl: string;
  isSubmitting?: boolean;
  errorMessage?: string | null;
  onSubmit: (e: React.FormEvent) => void;
  onCancel?: () => void;
}

export function FeedbackForm({
  type,
  onTypeChange,
  message,
  onMessageChange,
  currentUrl,
  isSubmitting = false,
  errorMessage = null,
  onSubmit,
  onCancel,
}: FeedbackFormProps) {
  const charCount = message.length;
  const isOverLimit = charCount > 1000;

  return (
    <form onSubmit={onSubmit} className="space-y-4" data-testid="feedback-form">
      <DialogHeader>
        <div className="flex items-center gap-2">
          <div className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <HelpCircle className="size-4.5" />
          </div>
          <div>
            <DialogTitle className="text-lg font-semibold tracking-tight">
              Send Feedback &amp; Bug Reports
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Help us improve DevOrbit. Tell us about bugs or feature ideas.
            </DialogDescription>
          </div>
        </div>
      </DialogHeader>

      {errorMessage && (
        <div
          role="alert"
          data-testid="feedback-error-banner"
          className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-destructive text-xs"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <p className="leading-tight font-medium">{errorMessage}</p>
        </div>
      )}

      <div className="space-y-4 py-1">
        {/* Feedback Type Selection Cards */}
        <div className="space-y-2">
          <Label className="text-xs font-semibold text-foreground">Feedback Type</Label>
          <div
            className="grid grid-cols-3 gap-2"
            role="radiogroup"
            aria-label="Feedback Type"
            data-testid="feedback-type-group"
          >
            {USER_FEEDBACK_TYPES.map((t) => {
              const Icon = TYPE_ICONS[t];
              const isSelected = type === t;
              return (
                <button
                  key={t}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  data-testid={`feedback-type-${t}`}
                  onClick={() => onTypeChange(t)}
                  disabled={isSubmitting}
                  className={cn(
                    "flex flex-col items-center justify-center gap-1.5 rounded-xl border p-2.5 text-center transition-all outline-none",
                    isSelected
                      ? "border-primary bg-primary/10 text-primary shadow-xs ring-1 ring-primary"
                      : "border-border/80 bg-card/60 text-muted-foreground hover:border-border hover:bg-muted/40 hover:text-foreground",
                    "disabled:pointer-events-none disabled:opacity-50"
                  )}
                >
                  <Icon
                    className={cn("size-4", isSelected ? "text-primary" : "text-muted-foreground")}
                  />
                  <span className="text-xs font-medium leading-tight">
                    {USER_FEEDBACK_TYPE_LABELS[t]}
                  </span>
                </button>
              );
            })}
          </div>
          <p className="text-[11px] text-muted-foreground/80">{TYPE_DESCRIPTIONS[type]}</p>
        </div>

        {/* Message Textarea */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <Label htmlFor="feedback-message" className="text-xs font-semibold text-foreground">
              Message
            </Label>
            <span
              className={cn(
                "text-[11px] font-mono",
                isOverLimit ? "text-destructive font-semibold" : "text-muted-foreground"
              )}
              data-testid="feedback-char-counter"
            >
              {`${charCount}/1000`}
            </span>
          </div>
          <Textarea
            id="feedback-message"
            data-testid="feedback-message-textarea"
            value={message}
            onChange={(e) => onMessageChange(e.target.value)}
            placeholder={
              type === "bug"
                ? "What happened? What did you expect instead?"
                : type === "feature_request"
                  ? "What would you like DevOrbit to support and why?"
                  : "Tell us what's on your mind..."
            }
            rows={4}
            maxLength={1000}
            disabled={isSubmitting}
            required
            className="min-h-[100px] text-xs resize-none"
          />
        </div>

        {/* Captured Context Preview */}
        <div className="rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-[11px] text-muted-foreground flex items-center justify-between">
          <span className="font-medium">Context:</span>
          <span
            className="font-mono truncate max-w-[280px]"
            title={currentUrl}
            data-testid="feedback-url-context"
          >
            {currentUrl}
          </span>
        </div>
      </div>

      <DialogFooter className="gap-2 sm:gap-0 pt-2 border-t border-border/40">
        {onCancel ? (
          <Button
            variant="outline"
            size="sm"
            disabled={isSubmitting}
            onClick={onCancel}
            type="button"
          >
            Cancel
          </Button>
        ) : (
          <DialogClose render={<Button variant="outline" size="sm" disabled={isSubmitting} />}>
            Cancel
          </DialogClose>
        )}
        <Button
          type="submit"
          size="sm"
          loading={isSubmitting}
          disabled={isSubmitting || !message.trim() || isOverLimit}
          data-testid="feedback-submit-button"
          className="font-medium"
        >
          Submit Feedback
        </Button>
      </DialogFooter>
    </form>
  );
}

export function FeedbackModal({
  open: controlledOpen,
  onOpenChange: setControlledOpen,
  trigger,
  defaultType = "bug",
}: FeedbackModalProps) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? controlledOpen : internalOpen;
  const setOpen = isControlled ? setControlledOpen! : setInternalOpen;

  const [type, setType] = useState<UserFeedbackType>(defaultType);
  const [message, setMessage] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSuccess, setIsSuccess] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const pathname = usePathname();
  const searchParams = useSearchParams();

  // Reset state when dialog opens
  useEffect(() => {
    if (open) {
      setType(defaultType);
      setMessage("");
      setIsSuccess(false);
      setErrorMessage(null);
    }
  }, [open, defaultType]);

  // Capture current URL with query params
  const getCurrentUrl = (): string => {
    const base = pathname || "/";
    const qs = searchParams?.toString();
    return qs ? `${base}?${qs}` : base;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!message.trim() || isSubmitting) return;

    setIsSubmitting(true);
    setErrorMessage(null);

    const pageUrl = getCurrentUrl();

    try {
      const res = await fetch("/api/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          type,
          message: message.trim(),
          page_url: pageUrl,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (!res.ok) {
        if (res.status === 429) {
          setErrorMessage(
            data.error || "Rate limit reached: Maximum 5 feedback submissions per hour."
          );
        } else {
          setErrorMessage(data.error || "Failed to submit feedback. Please try again.");
        }
        setIsSubmitting(false);
        return;
      }

      // Success transition
      setIsSuccess(true);
      setIsSubmitting(false);

      // Auto-close after 3 seconds
      const timeoutId = setTimeout(() => {
        setOpen(false);
        setIsSuccess(false);
        setMessage("");
      }, 3000);

      return () => clearTimeout(timeoutId);
    } catch {
      setErrorMessage("Network error: Could not reach the server. Please check your connection.");
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {trigger && <DialogTrigger render={<>{trigger}</>} />}

      <DialogContent className="sm:max-w-lg" data-testid="feedback-modal-content">
        {isSuccess ? (
          <FeedbackSuccessState
            onClose={() => {
              setOpen(false);
              setIsSuccess(false);
            }}
          />
        ) : (
          <FeedbackForm
            type={type}
            onTypeChange={setType}
            message={message}
            onMessageChange={setMessage}
            currentUrl={getCurrentUrl()}
            isSubmitting={isSubmitting}
            errorMessage={errorMessage}
            onSubmit={handleSubmit}
            onCancel={() => setOpen(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Floating "?" Button anchored to bottom-right corner of the dashboard layout.
 */
export function FloatingFeedbackButton() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <FeedbackModal open={open} onOpenChange={setOpen} />
      <Button
        size="icon"
        onClick={() => setOpen(true)}
        className="fixed bottom-6 right-6 z-40 size-11 rounded-full shadow-xl bg-primary text-primary-foreground hover:scale-105 transition-transform"
        aria-label="Help and feedback"
        data-testid="floating-feedback-button"
      >
        <HelpCircle className="size-5" />
      </Button>
    </>
  );
}
