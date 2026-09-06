"use client";

import { useActionState, useEffect, startTransition } from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, XCircle, AlertTriangle, ArrowRight, Home } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardFooter,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { approveRunAction, type ApprovalActionState } from "./actions";

export interface ApprovalClientProps {
  token: string;
  initialRunDetails?: {
    id: string;
    title: string;
    repoName?: string;
  };
  initialState?: ApprovalActionState;
  /** Custom action handler used for testing */
  actionHandler?: (
    token: string,
    prevState?: ApprovalActionState,
    formData?: FormData
  ) => Promise<ApprovalActionState>;
  /** Allow disabling auto-submit in tests if desired (default true) */
  autoSubmit?: boolean;
}

export function ApprovalClient({
  token,
  initialRunDetails,
  initialState = { status: "idle" },
  actionHandler = approveRunAction,
  autoSubmit = true,
}: ApprovalClientProps) {
  const boundAction = async (prevState: ApprovalActionState, formData?: FormData) => {
    return await actionHandler(token, prevState, formData);
  };

  const [state, formAction, isPending] = useActionState(boundAction, initialState);

  // Client-side auto-submit on mount
  // Headless email security scanners issuing HTTP GET requests never hydrate or run this hook
  useEffect(() => {
    if (autoSubmit && state.status === "idle") {
      startTransition(() => {
        formAction();
      });
    }
  }, [autoSubmit, state.status, formAction]);

  const targetRunId = state.runId || initialRunDetails?.id;
  const targetTitle = state.runTitle || initialRunDetails?.title;
  const targetRepo = state.repoName || initialRunDetails?.repoName;

  return (
    <Card className="relative w-full max-w-lg overflow-hidden rounded-3xl border border-zinc-200/80 bg-white/95 p-2 sm:p-6 shadow-2xl backdrop-blur-2xl dark:border-white/10 dark:bg-[#0a0b10]/95">
      {/* Top Hairline accent */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-linear-to-r from-blue-500 via-emerald-500 to-indigo-500" />

      {/* STATE 1: In-Flight Pending / Loading */}
      {(isPending || state.status === "idle" || state.status === "pending") && (
        <>
          <CardHeader className="text-center pt-8 pb-4">
            <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-2xl border border-blue-200 bg-blue-50/80 shadow-sm dark:border-blue-900/50 dark:bg-blue-950/40">
              <Loader2 className="size-8 text-blue-600 dark:text-blue-400 animate-spin" />
            </div>
            <CardTitle className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
              Approving AI Run
            </CardTitle>
            <CardDescription className="text-sm text-zinc-500 dark:text-zinc-400 mt-2">
              Validating cryptographic token and signaling Temporal workflow...
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-center py-4">
            {targetTitle && (
              <div className="rounded-xl border border-zinc-200/80 bg-zinc-50/80 p-3 text-xs dark:border-white/5 dark:bg-white/3">
                <span className="font-semibold text-zinc-700 dark:text-zinc-300">Run:</span>{" "}
                <span className="text-zinc-900 dark:text-zinc-100">{targetTitle}</span>
              </div>
            )}
            <div className="flex items-center justify-center gap-2 text-xs text-zinc-400 dark:text-zinc-500 font-mono">
              <span>Executing single-use token consumption</span>
            </div>
          </CardContent>
        </>
      )}

      {/* STATE 2: Success */}
      {!isPending && state.status === "success" && (
        <>
          <CardHeader className="text-center pt-8 pb-4">
            <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-2xl border border-emerald-200 bg-emerald-50/80 shadow-sm dark:border-emerald-900/50 dark:bg-emerald-950/40">
              <CheckCircle2 className="size-8 text-emerald-600 dark:text-emerald-400" />
            </div>
            <CardTitle className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
              Run Approved!
            </CardTitle>
            <CardDescription className="text-sm text-zinc-600 dark:text-zinc-300 mt-2">
              {state.message || "Approval verified. The workflow is resuming autonomous execution."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 py-2">
            {(targetTitle || targetRepo) && (
              <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/80 p-4 text-sm dark:border-white/8 dark:bg-white/3">
                {targetRepo && (
                  <div className="text-xs text-zinc-500 font-mono mb-1">{targetRepo}</div>
                )}
                {targetTitle && (
                  <div className="font-medium text-zinc-900 dark:text-zinc-100">{targetTitle}</div>
                )}
                {targetRunId && (
                  <div className="text-xs text-zinc-400 font-mono mt-2">ID: {targetRunId}</div>
                )}
              </div>
            )}
          </CardContent>
          <CardFooter className="pt-4 flex flex-col gap-2 sm:flex-row">
            {targetRunId ? (
              <Button
                render={<Link href={`/runs/${targetRunId}`} />}
                className="w-full h-11 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-white"
              >
                <span>View Run in Dashboard</span>
                <ArrowRight className="size-4 ml-2" />
              </Button>
            ) : (
              <Button render={<Link href="/dashboard" />} className="w-full h-11 rounded-xl">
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
          <CardHeader className="text-center pt-8 pb-4">
            <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50/80 shadow-sm dark:border-amber-900/50 dark:bg-amber-950/40">
              <AlertTriangle className="size-8 text-amber-600 dark:text-amber-400" />
            </div>
            <CardTitle className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
              Already Processed
            </CardTitle>
            <CardDescription className="text-sm text-zinc-500 dark:text-zinc-400 mt-2">
              {state.message || "This run is no longer waiting for approval."}
            </CardDescription>
          </CardHeader>
          <CardFooter className="pt-4">
            {targetRunId ? (
              <Button
                render={<Link href={`/runs/${targetRunId}`} />}
                variant="outline"
                className="w-full h-11 rounded-xl"
              >
                <span>View Current Status</span>
                <ArrowRight className="size-4 ml-2" />
              </Button>
            ) : (
              <Button
                render={<Link href="/" />}
                variant="outline"
                className="w-full h-11 rounded-xl"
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
          <CardHeader className="text-center pt-8 pb-4">
            <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-2xl border border-red-200 bg-red-50/80 shadow-sm dark:border-red-900/50 dark:bg-red-950/40">
              <XCircle className="size-8 text-red-600 dark:text-red-400" />
            </div>
            <CardTitle className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
              {state.status === "expired" ? "Expired or Invalid Token" : "Approval Error"}
            </CardTitle>
            <CardDescription className="text-sm text-zinc-500 dark:text-zinc-400 mt-2">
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
                To approve or review this run, please log in directly to your DevOrbit dashboard.
              </AlertDescription>
            </Alert>
          </CardContent>
          <CardFooter className="pt-4">
            <Button render={<Link href="/dashboard" />} className="w-full h-11 rounded-xl">
              <span>Go to Dashboard</span>
              <ArrowRight className="size-4 ml-2" />
            </Button>
          </CardFooter>
        </>
      )}
    </Card>
  );
}
