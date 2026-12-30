"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Loader2, XCircle, ArrowRight, Home } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { RejectionActionState } from "./actions";

export interface RejectionClientProps {
  token: string;
  initialRunDetails?: {
    id: string;
    title: string;
    repoName?: string;
    planSummary?: string;
  };
  initialState?: RejectionActionState;
  /** Run destination supplied by a caller that already has the review context. */
  runHref?: string;
  /** The live route supplies the decision action. */
  actionHandler?: (
    token: string,
    reason?: string,
    prevState?: RejectionActionState,
    formData?: FormData
  ) => Promise<RejectionActionState>;
}

/** Confirms the rejection and displays the result and its navigation action. */
export function RejectionClient({
  token,
  initialRunDetails,
  initialState = { status: "idle" },
  runHref,
  actionHandler,
}: RejectionClientProps) {
  const [reason, setReason] = useState("");

  const boundAction = async (prevState: RejectionActionState, formData?: FormData) => {
    if (!actionHandler) return prevState;
    const inputReason = (formData?.get("reason") as string | undefined) ?? reason;
    return await actionHandler(token, inputReason, prevState, formData);
  };

  const [state, formAction, isPending] = useActionState(boundAction, initialState);

  const targetTitle = state.runTitle || initialRunDetails?.title;
  const targetRepo = state.repoName || initialRunDetails?.repoName;
  const targetSummary = initialRunDetails?.planSummary;

  return (
    <Card variant="outline" className="w-full min-w-0 bg-panel">
      {/* STATE 1: Confirmation Screen (idle) */}
      {!isPending && state.status === "idle" && (
        <form action={formAction}>
          <input type="hidden" name="token" value={token} />
          <CardHeader className="gap-2 pb-4">
            <div className="mb-2 flex size-10 items-center justify-center rounded-lg border border-hairline bg-tint-warning">
              <AlertTriangle aria-hidden="true" className="size-5 text-warning" />
            </div>
            <h1 className="text-title font-medium tracking-tight text-text wrap-anywhere">
              Reject AI Work Plan?
            </h1>
            <CardDescription className="text-ui text-text-muted wrap-anywhere">
              Rejecting this plan halts autonomous execution. Since this cannot be easily undone,
              please confirm your decision.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4 py-2">
            {targetTitle && (
              <div className="rounded-lg border border-hairline bg-surface p-4 text-ui wrap-anywhere">
                {targetRepo && (
                  <div className="text-xs text-text-muted font-mono mb-1">{targetRepo}</div>
                )}
                <div className="font-semibold text-text">{targetTitle}</div>
                {targetSummary && (
                  <p className="text-caption text-text-muted mt-2">{targetSummary}</p>
                )}
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor="reason" className="block text-xs font-medium text-text">
                Rejection Reason / Steering Feedback (Optional):
              </label>
              <textarea
                id="reason"
                name="reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Scope is too broad, please split into two issues or preserve existing cache..."
                className="w-full rounded-lg border border-border-control bg-bg px-3 py-2 text-body text-text placeholder:text-text-muted sm:text-ui"
              />
            </div>
          </CardContent>

          <CardFooter className="flex-col items-stretch gap-2 border-t border-hairline pt-4 sm:flex-row sm:flex-wrap">
            <Button
              type="submit"
              disabled={!actionHandler}
              variant="destructive"
              className="min-h-(--target) sm:grow"
            >
              Confirm Rejection
            </Button>
            <Button
              type="button"
              variant="outline"
              render={<Link href="/dashboard" />}
              className="min-h-(--target) sm:grow"
            >
              Cancel
            </Button>
          </CardFooter>
        </form>
      )}

      {/* STATE 2: Pending Execution */}
      {isPending && (
        <>
          <CardHeader className="gap-2 pb-4">
            <div className="mb-2 flex size-10 items-center justify-center rounded-lg border border-hairline bg-tint-danger">
              <Loader2 aria-hidden="true" className="size-5 text-danger motion-safe:animate-spin" />
            </div>
            <h1 className="text-title font-medium tracking-tight text-text wrap-anywhere">
              Rejecting AI Run
            </h1>
            <CardDescription className="text-ui text-text-muted wrap-anywhere">
              Consuming token and signaling Temporal workflow...
            </CardDescription>
          </CardHeader>
        </>
      )}

      {/* STATE 3: Success (Rejected) */}
      {!isPending && state.status === "success" && (
        <>
          <CardHeader className="gap-2 pb-4">
            <div className="mb-2 flex size-10 items-center justify-center rounded-lg border border-hairline bg-surface">
              <CheckCircle2 aria-hidden="true" className="size-5 text-text" />
            </div>
            <h1 className="text-title font-medium tracking-tight text-text wrap-anywhere">
              Plan Rejected
            </h1>
            <CardDescription className="text-ui text-text-muted wrap-anywhere">
              {state.message || "The run plan was rejected and the workflow has been halted."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 py-2">
            {state.reason && (
              <div className="rounded-lg border border-hairline bg-surface p-4 text-ui wrap-anywhere">
                <span className="font-semibold text-text">Recorded reason:</span>{" "}
                <span className="text-text">{state.reason}</span>
              </div>
            )}
          </CardContent>
          <CardFooter className="flex flex-wrap gap-2 border-t border-hairline pt-4 sm:flex-nowrap">
            {runHref ? (
              <Button render={<Link href={runHref} />} className="min-h-(--target) w-full">
                <span>View Run in Dashboard</span>
                <ArrowRight className="size-4 ml-2" />
              </Button>
            ) : (
              <Button render={<Link href="/dashboard" />} className="min-h-(--target) w-full">
                <span>Go to Dashboard</span>
                <Home className="size-4 ml-2" />
              </Button>
            )}
          </CardFooter>
        </>
      )}

      {/* STATE 4: Already Processed */}
      {!isPending && state.status === "already_processed" && (
        <>
          <CardHeader className="gap-2 pb-4">
            <div className="mb-2 flex size-10 items-center justify-center rounded-lg border border-hairline bg-tint-warning">
              <AlertTriangle aria-hidden="true" className="size-5 text-warning" />
            </div>
            <h1 className="text-title font-medium tracking-tight text-text wrap-anywhere">
              Already Processed
            </h1>
            <CardDescription className="text-ui text-text-muted wrap-anywhere">
              {state.message || "This run is no longer waiting for approval."}
            </CardDescription>
          </CardHeader>
          <CardFooter className="border-t border-hairline pt-4">
            <Button
              render={<Link href="/dashboard" />}
              variant="outline"
              className="min-h-(--target) w-full"
            >
              <span>Go to Dashboard</span>
            </Button>
          </CardFooter>
        </>
      )}

      {/* STATE 5: Expired / Error */}
      {!isPending && (state.status === "expired" || state.status === "error") && (
        <>
          <CardHeader className="gap-2 pb-4">
            <div className="mb-2 flex size-10 items-center justify-center rounded-lg border border-hairline bg-tint-danger">
              <XCircle aria-hidden="true" className="size-5 text-danger" />
            </div>
            <h1 className="text-title font-medium tracking-tight text-text wrap-anywhere">
              {state.status === "expired" ? "Expired or Invalid Token" : "Rejection Error"}
            </h1>
            <CardDescription className="text-ui text-text-muted wrap-anywhere">
              {state.status === "expired"
                ? "This single-use magic link is expired, invalid, or has already been consumed."
                : state.message || "An unexpected error occurred while processing this rejection."}
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2">
            <Alert variant="destructive" className="rounded-xl">
              <AlertTitle>Action Required</AlertTitle>
              <AlertDescription className="text-xs">
                To manage this run, please log in directly to your DevOrbyx dashboard.
              </AlertDescription>
            </Alert>
          </CardContent>
          <CardFooter className="border-t border-hairline pt-4">
            <Button render={<Link href="/dashboard" />} className="min-h-(--target) w-full">
              <span>Go to Dashboard</span>
              <ArrowRight className="size-4 ml-2" />
            </Button>
          </CardFooter>
        </>
      )}
    </Card>
  );
}
