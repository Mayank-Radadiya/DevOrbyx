"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { usePathname } from "next/navigation";
import { z } from "zod";
import { AlertCircle, Bug } from "lucide-react";
import {
  reportIssueSchema,
  FEEDBACK_CATEGORIES,
  FEEDBACK_CATEGORY_LABELS,
  type ReportIssueInput,
} from "@/lib/validations/feedback";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { toastManager } from "@/components/ui/toast";

/**
 * Category dropdown for the report form. Rendered standalone (exported) so
 * UI tests can assert the option set without opening the portal-based dialog.
 */
export function FeedbackCategorySelect({
  value,
  onValueChange,
  disabled = false,
}: {
  value: string;
  onValueChange: (category: string) => void;
  disabled?: boolean;
}) {
  return (
    <Select value={value} onValueChange={onValueChange} disabled={disabled}>
      <SelectTrigger data-testid="feedback-category-trigger">
        <SelectValue placeholder="Select a category" />
      </SelectTrigger>
      <SelectContent>
        {FEEDBACK_CATEGORIES.map((c) => (
          <SelectItem key={c} value={c} data-testid={`feedback-category-${c}`}>
            {FEEDBACK_CATEGORY_LABELS[c]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/**
 * Floating "Report Issue" button + dialog (Task 91).
 * Files a GitHub issue in the team feedback repo via /api/internal/feedback.
 */
export function ReportIssueButton() {
  const [open, setOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const pathname = usePathname();

  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<z.input<typeof reportIssueSchema>, unknown, ReportIssueInput>({
    resolver: zodResolver(reportIssueSchema),
    defaultValues: {
      category: "bug",
      title: "",
      description: "",
      includeDebugInfo: false,
    },
  });

  const includeDebugInfo = watch("includeDebugInfo");
  const category = watch("category");

  const onSubmit = async (values: ReportIssueInput) => {
    setErrorMessage(null);

    try {
      const response = await fetch("/api/internal/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...values, currentPath: pathname }),
      });

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        const message = data?.error ?? "Failed to submit your report. Please try again.";
        setErrorMessage(message);
        toastManager.add({
          title: "Report not submitted",
          description: message,
          type: "error",
        });
        return;
      }

      toastManager.add({
        title: "Report submitted",
        description: data?.issueUrl
          ? `Thanks! Your report was filed as ${data.issueUrl}.`
          : "Thanks! Our team will take a look.",
        type: "success",
      });

      reset();
      setOpen(false);
    } catch {
      const msg = "Network error while connecting to the server. Please try again later.";
      setErrorMessage(msg);
      toastManager.add({
        title: "Network error",
        description: msg,
        type: "error",
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            size="icon"
            className="fixed bottom-6 right-6 z-50 size-12 rounded-full shadow-lg"
            aria-label="Report an issue"
            data-testid="report-issue-button"
          >
            <Bug className="size-5" />
          </Button>
        }
      />
      <DialogContent className="sm:max-w-md">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <Bug className="size-5 text-primary" />
              Report Issue
            </DialogTitle>
            <DialogDescription>
              Spotted a bug or have a suggestion? Tell us and we&apos;ll look into it.
            </DialogDescription>
          </DialogHeader>

          {errorMessage && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-destructive/30 bg-destructive/10 p-3 text-destructive text-sm"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <p className="leading-tight">{errorMessage}</p>
            </div>
          )}

          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label htmlFor="feedback-category" className="font-medium text-sm">
                Category
              </Label>
              <FeedbackCategorySelect
                value={category}
                disabled={isSubmitting}
                onValueChange={(v) =>
                  setValue("category", v as ReportIssueInput["category"], { shouldValidate: true })
                }
              />
              {errors.category && (
                <p className="text-destructive text-xs font-medium">{errors.category.message}</p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="feedback-title" className="font-medium text-sm">
                Title
              </Label>
              <Input
                id="feedback-title"
                placeholder="Short summary of the issue"
                autoComplete="off"
                disabled={isSubmitting}
                aria-invalid={Boolean(errors.title)}
                aria-describedby={errors.title ? "feedback-title-error" : undefined}
                data-testid="feedback-title-input"
                {...register("title")}
              />
              {errors.title && (
                <p id="feedback-title-error" className="text-destructive text-xs font-medium">
                  {errors.title.message}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="feedback-description" className="font-medium text-sm">
                Description
              </Label>
              <Textarea
                id="feedback-description"
                placeholder="What happened? What did you expect instead?"
                rows={5}
                disabled={isSubmitting}
                aria-invalid={Boolean(errors.description)}
                aria-describedby={errors.description ? "feedback-description-error" : undefined}
                data-testid="feedback-description-textarea"
                {...register("description")}
              />
              {errors.description && (
                <p id="feedback-description-error" className="text-destructive text-xs font-medium">
                  {errors.description.message}
                </p>
              )}
            </div>

            <Checkbox
              checked={includeDebugInfo ?? false}
              onCheckedChange={(checked) => setValue("includeDebugInfo", checked)}
              label="Include debug info (your last 5 notifications)"
              disabled={isSubmitting}
              aria-label="Include debug info"
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <DialogClose render={<Button variant="outline" disabled={isSubmitting} />}>
              Cancel
            </DialogClose>
            <Button
              type="submit"
              loading={isSubmitting}
              disabled={isSubmitting}
              className="font-medium"
            >
              Submit Report
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
