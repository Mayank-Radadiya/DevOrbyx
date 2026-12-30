"use client";

import { useActionState, useEffect, startTransition } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, XCircle, AlertTriangle, ArrowRight, Home } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardFooter } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import type { ApprovalActionState } from "./actions";

export interface ApprovalClientProps {
  token: string;
  initialRunDetails?: {
    id: string;
    title: string;
    repoName?: string;
  };
  initialState?: ApprovalActionState;
  /** Run destination supplied by a caller that already has the review context. */
  runHref?: string;
  /** The live route supplies the decision action. */
  actionHandler?: (
    token: string,
    prevState?: ApprovalActionState,
    formData?: FormData
  ) => Promise<ApprovalActionState>;
  /** Allow disabling auto-submit in tests if desired (default true) */
  autoSubmit?: boolean;
}

/** Displays the approval decision and its recovery or dashboard action. */
export function ApprovalClient({
  token,
  initialRunDetails,
  initialState = { status: "idle" },
  runHref,
  actionHandler,
  autoSubmit = true,
}: ApprovalClientProps) {
  const boundAction = async (prevState: ApprovalActionState, formData?: FormData) => {
    if (!actionHandler) return prevState;
    return await actionHandler(token, prevState, formData);
  };

  const [state, formAction, isPending] = useActionState(boundAction, initialState);

  // Client-side auto-submit on mount
  // Headless email security scanners issuing HTTP GET requests never hydrate or run this hook
  useEffect(() => {
    if (actionHandler && autoSubmit && state.status === "idle") {
      startTransition(() => {
        formAction();
      });
    }
  }, [actionHandler, autoSubmit, state.status, formAction]);

  const targetRunId = state.runId || initialRunDetails?.id;
  const targetTitle = state.runTitle || initialRunDetails?.title;
  const targetRepo = state.repoName || initialRunDetails?.repoName;

  return (
    <Card variant="outline" className="w-full min-w-0 bg-panel">
      {/* STATE 1: In-Flight Pending / Loading */}
      {(isPending || state.status === "idle" || state.status === "pending") && (
        <>
          <CardHeader className="gap-2 pb-4">
            <div className="mb-2 flex size-10 items-center justify-center rounded-lg border border-hairline bg-tint-accent">
              <Loader2
                aria-hidden="true"
                className="size-5 text-primary motion-safe:animate-spin"
              />
            </div>
            <h1 className="text-title font-medium tracking-tight text-text wrap-anywhere">
              Approving AI Run
            </h1>
            <CardDescription className="text-ui text-text-muted wrap-anywhere">
              Validating cryptographic token and signaling Temporal workflow...
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pb-4">
            {(targetTitle || targetRepo) && (
              <div className="rounded-lg border border-hairline bg-surface p-4 text-ui wrap-anywhere">
                {targetRepo && (
                  <p className="font-mono text-caption text-text-muted">{targetRepo}</p>
                )}
                {targetTitle && <p className="font-medium">{targetTitle}</p>}
              </div>
            )}
            <div role="status" className="text-caption text-text-muted">
              <span>Executing single-use token consumption</span>
            </div>
          </CardContent>
        </>
      )}

      {/* STATE 2: Success */}
      {!isPending && state.status === "success" && (
        <>
          <CardHeader className="gap-2 pb-4">
            <div className="mb-2 flex size-10 items-center justify-center rounded-lg border border-hairline bg-tint-success">
              <CheckCircle2 aria-hidden="true" className="size-5 text-success" />
            </div>
            <h1 className="text-title font-medium tracking-tight text-text wrap-anywhere">
              Run Approved!
            </h1>
            <CardDescription className="text-ui text-text-muted wrap-anywhere">
              {state.message || "Approval verified. The workflow is resuming autonomous execution."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 py-2">
            {(targetTitle || targetRepo) && (
              <div className="rounded-lg border border-hairline bg-surface p-4 text-ui wrap-anywhere">
                {targetRepo && (
                  <div className="text-xs text-text-muted font-mono mb-1">{targetRepo}</div>
                )}
                {targetTitle && <div className="font-medium text-text">{targetTitle}</div>}
                {targetRunId && (
                  <div className="text-xs text-text-muted font-mono mt-2">ID: {targetRunId}</div>
                )}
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

      {/* STATE 3: Already Processed */}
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
            {targetRunId ? (
              <Button
                render={<Link href={`/runs/${targetRunId}`} />}
                variant="outline"
                className="min-h-(--target) w-full"
              >
                <span>View Current Status</span>
                <ArrowRight className="size-4 ml-2" />
              </Button>
            ) : (
              <Button
                render={<Link href="/" />}
                variant="outline"
                className="min-h-(--target) w-full"
              >
                <span>Return to Home</span>
              </Button>
            )}
          </CardFooter>
        </>
      )}

      {/* STATE 4: Expired or Invalid Token */}
      {!isPending && (state.status === "expired" || state.status === "error") && (
        <>
          <CardHeader className="gap-2 pb-4">
            <div className="mb-2 flex size-10 items-center justify-center rounded-lg border border-hairline bg-tint-danger">
              <XCircle aria-hidden="true" className="size-5 text-danger" />
            </div>
            <h1 className="text-title font-medium tracking-tight text-text wrap-anywhere">
              {state.status === "expired" ? "Expired or Invalid Token" : "Approval Error"}
            </h1>
            <CardDescription className="text-ui text-text-muted wrap-anywhere">
              {state.status === "expired"
                ? "This single-use magic link is expired, invalid, or has already been consumed."
                : state.message ||
                  "An unexpected error occurred while attempting to approve this run."}
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2">
            <Alert variant="destructive" className="rounded-xl">
              <AlertTitle>Action Required</AlertTitle>
              <AlertDescription className="text-xs">
                To approve or review this run, please log in directly to your DevOrbyx dashboard.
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
