"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Loader2, XCircle, ArrowRight, Home } from "lucide-react";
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
import { rejectRunAction, type RejectionActionState } from "./actions";

export interface RejectionClientProps {
  token: string;
  initialRunDetails?: {
    id: string;
    title: string;
    repoName?: string;
    planSummary?: string;
  };
  initialState?: RejectionActionState;
  /** Custom action handler used for testing */
  actionHandler?: (
    token: string,
    reason?: string,
    prevState?: RejectionActionState,
    formData?: FormData
  ) => Promise<RejectionActionState>;
}

export function RejectionClient({
  token,
  initialRunDetails,
  initialState = { status: "idle" },
  actionHandler = rejectRunAction,
}: RejectionClientProps) {
  const [reason, setReason] = useState("");

  const boundAction = async (prevState: RejectionActionState, formData?: FormData) => {
    const inputReason = (formData?.get("reason") as string | undefined) ?? reason;
    return await actionHandler(token, inputReason, prevState, formData);
  };

  const [state, formAction, isPending] = useActionState(boundAction, initialState);

  const targetRunId = state.runId || initialRunDetails?.id;
  const targetTitle = state.runTitle || initialRunDetails?.title;
  const targetRepo = state.repoName || initialRunDetails?.repoName;
  const targetSummary = initialRunDetails?.planSummary;

  return (
    <Card className="relative w-full max-w-lg overflow-hidden rounded-3xl border border-zinc-200/80 bg-white/95 p-2 sm:p-6 shadow-2xl backdrop-blur-2xl dark:border-white/10 dark:bg-[#0a0b10]/95">
      {/* Top Hairline accent */}
      <div className="pointer-events-none absolute inset-x-0 top-0 h-1 bg-linear-to-r from-red-500 via-amber-500 to-rose-600" />

      {/* STATE 1: Confirmation Screen (idle) */}
      {!isPending && state.status === "idle" && (
        <form action={formAction}>
          <input type="hidden" name="token" value={token} />
          <CardHeader className="text-center pt-8 pb-4">
            <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50/80 shadow-sm dark:border-amber-900/50 dark:bg-amber-950/40">
              <AlertTriangle className="size-8 text-amber-600 dark:text-amber-400" />
            </div>
            <CardTitle className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
              Reject AI Work Plan?
            </CardTitle>
            <CardDescription className="text-sm text-zinc-500 dark:text-zinc-400 mt-2">
              Rejecting this plan halts autonomous execution. Since this cannot be easily undone,
              please confirm your decision.
            </CardDescription>
          </CardHeader>

          <CardContent className="space-y-4 py-2">
            {targetTitle && (
              <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/80 p-4 text-sm dark:border-white/8 dark:bg-white/3">
                {targetRepo && (
                  <div className="text-xs text-zinc-500 font-mono mb-1">{targetRepo}</div>
                )}
                <div className="font-semibold text-zinc-900 dark:text-zinc-100">{targetTitle}</div>
                {targetSummary && (
                  <p className="text-xs text-zinc-600 dark:text-zinc-300 mt-2 line-clamp-3">
                    {targetSummary}
                  </p>
                )}
              </div>
            )}

            <div className="space-y-2">
              <label
                htmlFor="reason"
                className="block text-xs font-medium text-zinc-700 dark:text-zinc-300"
              >
                Rejection Reason / Steering Feedback (Optional):
              </label>
              <textarea
                id="reason"
                name="reason"
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="e.g. Scope is too broad, please split into two issues or preserve existing cache..."
                className="w-full rounded-xl border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-900 placeholder:text-zinc-400 focus:border-red-500 focus:outline-none focus:ring-1 focus:ring-red-500 dark:border-white/10 dark:bg-[#12141c] dark:text-zinc-100 dark:placeholder:text-zinc-500"
              />
            </div>
          </CardContent>

          <CardFooter className="pt-4 flex flex-col gap-2 sm:flex-row">
            <Button
              type="submit"
              variant="destructive"
              className="w-full h-11 rounded-xl bg-red-600 hover:bg-red-700 text-white font-semibold"
            >
              Confirm Rejection
            </Button>
            <Button
              type="button"
              variant="outline"
              render={<Link href="/dashboard" />}
              className="w-full h-11 rounded-xl"
            >
              Cancel
            </Button>
          </CardFooter>
        </form>
      )}

      {/* STATE 2: Pending Execution */}
      {isPending && (
        <>
          <CardHeader className="text-center pt-8 pb-4">
            <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-2xl border border-red-200 bg-red-50/80 shadow-sm dark:border-red-900/50 dark:bg-red-950/40">
              <Loader2 className="size-8 text-red-600 dark:text-red-400 animate-spin" />
            </div>
            <CardTitle className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
              Rejecting AI Run
            </CardTitle>
            <CardDescription className="text-sm text-zinc-500 dark:text-zinc-400 mt-2">
              Consuming token and signaling Temporal workflow...
            </CardDescription>
          </CardHeader>
        </>
      )}

      {/* STATE 3: Success (Rejected) */}
      {!isPending && state.status === "success" && (
        <>
          <CardHeader className="text-center pt-8 pb-4">
            <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-2xl border border-zinc-200 bg-zinc-100 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
              <CheckCircle2 className="size-8 text-zinc-700 dark:text-zinc-300" />
            </div>
            <CardTitle className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
              Plan Rejected
            </CardTitle>
            <CardDescription className="text-sm text-zinc-600 dark:text-zinc-300 mt-2">
              {state.message || "The run plan was rejected and the workflow has been halted."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 py-2">
            {state.reason && (
              <div className="rounded-2xl border border-zinc-200/80 bg-zinc-50/80 p-4 text-xs dark:border-white/8 dark:bg-white/3">
                <span className="font-semibold text-zinc-700 dark:text-zinc-300">
                  Recorded reason:
                </span>{" "}
                <span className="text-zinc-900 dark:text-zinc-100">{state.reason}</span>
              </div>
            )}
          </CardContent>
          <CardFooter className="pt-4 flex flex-col gap-2 sm:flex-row">
            {targetRunId ? (
              <Button
                render={<Link href={`/runs/${targetRunId}`} />}
                className="w-full h-11 rounded-xl"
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

      {/* STATE 4: Already Processed */}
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
            <Button
              render={<Link href="/dashboard" />}
              variant="outline"
              className="w-full h-11 rounded-xl"
            >
              <span>Go to Dashboard</span>
            </Button>
          </CardFooter>
        </>
      )}

      {/* STATE 5: Expired / Error */}
      {!isPending && (state.status === "expired" || state.status === "error") && (
        <>
          <CardHeader className="text-center pt-8 pb-4">
            <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-2xl border border-red-200 bg-red-50/80 shadow-sm dark:border-red-900/50 dark:bg-red-950/40">
              <XCircle className="size-8 text-red-600 dark:text-red-400" />
            </div>
            <CardTitle className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100">
              {state.status === "expired" ? "Expired or Invalid Token" : "Rejection Error"}
            </CardTitle>
            <CardDescription className="text-sm text-zinc-500 dark:text-zinc-400 mt-2">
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
