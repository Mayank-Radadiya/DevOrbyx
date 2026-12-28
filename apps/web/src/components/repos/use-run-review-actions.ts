import { startTransition, useActionState, useCallback, useOptimistic, useState } from "react";
import { toastManager } from "@/components/ui/toast";
import { postCancelRun, postMarkResolved } from "@/lib/runs/conflict-actions";
import type { RunReviewViewProps } from "./run-review-types";

type RunReviewActionOptions = Pick<RunReviewViewProps, "orgId" | "repoId" | "runId"> & {
  runStatus: string;
  refresh: () => Promise<void>;
};

/** Owns run mutations and the pending state shared by their controls. */
export function useRunReviewActions({
  orgId,
  repoId,
  runId,
  runStatus,
  refresh,
}: RunReviewActionOptions) {
  const [busy, setBusy] = useState<string | null>(null);
  const [steerInstruction, setSteerInstruction] = useState("");
  const [clarificationAnswer, setClarificationAnswer] = useState("");

  // Task 71: optimistic status — flips immediately on click, reverted
  // automatically if the server action errors.
  const [status, setOptimisticStatus] = useOptimistic(
    runStatus,
    (_current: string, next: string) => next
  );

  // Task 71: useActionState-driven decisions with inline Zod/API errors.
  const [decisionState, decisionAction, decisionPending] = useActionState(
    async (
      _prev: { action: "approve" | "reject"; error?: string } | null,
      formData: FormData
    ): Promise<{ action: "approve" | "reject"; error?: string } | null> => {
      const action = formData.get("action") === "reject" ? "reject" : "approve";
      const reason = String(formData.get("reason") ?? "");
      startTransition(() => setOptimisticStatus(action === "approve" ? "approved" : "rejected"));
      try {
        const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs/${runId}/${action}`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(action === "reject" ? { reason: reason || undefined } : {}),
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          details?: Record<string, string[]>;
        };
        if (!res.ok) {
          const fieldErrors = data.details
            ? Object.values(data.details).flat().filter(Boolean).join(", ")
            : "";
          return {
            action,
            error: [data.error, fieldErrors].filter(Boolean).join(": ") || `HTTP ${res.status}`,
          };
        }
        toastManager.add({ title: `Run ${action}d`, type: "success" });
        await refresh();
        return null;
      } catch (err) {
        return { action, error: err instanceof Error ? err.message : "Network error" };
      }
    },
    null
  );
  const steer = useCallback(async () => {
    if (!steerInstruction.trim()) return;
    setBusy("steer");
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs/${runId}/plan/edit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ instruction: steerInstruction.trim() }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toastManager.add({ title: "Steering failed", description: data.error, type: "error" });
        return;
      }
      setSteerInstruction("");
      toastManager.add({
        title: "Regenerating plan",
        description: "The agent is rewriting the plan with your steering.",
        type: "success",
      });
      // Poll once after a short delay so the reviewer sees the fresh plan.
      setTimeout(() => void refresh(), 4000);
    } finally {
      setBusy(null);
    }
  }, [orgId, repoId, runId, steerInstruction, refresh]);

  const regenerate = useCallback(async () => {
    setBusy("regen");
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs/${runId}/plan/regenerate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toastManager.add({
          title: "Regeneration failed",
          description: data.error,
          type: "error",
        });
        return;
      }
      toastManager.add({
        title: "Regenerating plan",
        description: "The agent is rewriting the plan; Gate A will re-check it.",
        type: "success",
      });
      setTimeout(() => void refresh(), 4000);
    } finally {
      setBusy(null);
    }
  }, [orgId, repoId, runId, refresh]);

  const rerun = useCallback(async () => {
    setBusy("rerun");
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs/${runId}/rerun`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = (await res.json()) as { error?: string; runId?: string };
      if (!res.ok || !data.runId) {
        toastManager.add({ title: "Rerun failed", description: data.error, type: "error" });
        return;
      }
      toastManager.add({ title: "Rerun started", type: "success" });
      const parts = window.location.pathname.split("/");
      window.location.href = `${parts.slice(0, -1).join("/")}/${data.runId}`;
    } finally {
      setBusy(null);
    }
  }, [orgId, repoId, runId]);

  const submitClarification = useCallback(async () => {
    if (!clarificationAnswer.trim()) return;
    setBusy("answer");
    try {
      const res = await fetch(`/api/runs/${runId}/answer`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answer: clarificationAnswer.trim() }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toastManager.add({
          title: "Failed to submit answer",
          description: data.error,
          type: "error",
        });
        return;
      }
      toastManager.add({
        title: "Answer submitted",
        description: "Agent execution resumed.",
        type: "success",
      });
      setClarificationAnswer("");
      setTimeout(() => void refresh(), 3000);
    } finally {
      setBusy(null);
    }
  }, [runId, clarificationAnswer, refresh]);

  const resumeBudget = useCallback(async () => {
    setBusy("resume-budget");
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs/${runId}/resume-budget`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toastManager.add({ title: "Resume failed", description: data.error, type: "error" });
        return;
      }
      toastManager.add({ title: "Budget resumed", type: "success" });
      setTimeout(() => void refresh(), 4000);
    } finally {
      setBusy(null);
    }
  }, [orgId, repoId, runId, refresh]);

  const markResolved = useCallback(async () => {
    setBusy("resolve-conflict");
    try {
      const result = await postMarkResolved(fetch, orgId, repoId, runId);
      if (!result.ok) {
        toastManager.add({
          title: "Mark resolved failed",
          description: result.error,
          type: "error",
        });
        return;
      }
      toastManager.add({ title: "Conflict marked resolved", type: "success" });
      setTimeout(() => void refresh(), 4000);
    } finally {
      setBusy(null);
    }
  }, [orgId, repoId, runId, refresh]);

  const cancelRun = useCallback(async () => {
    setBusy("cancel");
    try {
      const result = await postCancelRun(fetch, orgId, repoId, runId);
      if (!result.ok) {
        toastManager.add({ title: "Cancel failed", description: result.error, type: "error" });
        return;
      }
      toastManager.add({ title: "Run cancelled", type: "success" });
      setTimeout(() => void refresh(), 4000);
    } finally {
      setBusy(null);
    }
  }, [orgId, repoId, runId, refresh]);

  const retryTests = useCallback(async () => {
    setBusy("retry");
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs/${runId}/retry-tests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toastManager.add({ title: "Retry failed", description: data.error, type: "error" });
        return;
      }
      toastManager.add({ title: "Re-running tests", type: "success" });
      setTimeout(() => void refresh(), 4000);
    } finally {
      setBusy(null);
    }
  }, [orgId, repoId, runId, refresh]);

  return {
    status,
    busy,
    decisionState,
    decisionAction,
    decisionPending,
    steerInstruction,
    setSteerInstruction,
    steer,
    regenerate,
    rerun,
    clarificationAnswer,
    setClarificationAnswer,
    submitClarification,
    resumeBudget,
    markResolved,
    cancelRun,
    retryTests,
  };
}
