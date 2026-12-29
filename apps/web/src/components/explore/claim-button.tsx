"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";

/**
 * Task 167 — Claim button. Requires GitHub OAuth: unauthenticated clicks
 * redirect to sign-in with a callback back to the explore page.
 * On success the contributor lands on /track/[runId] (Task 168).
 */
export function ClaimButton({ issueId, claimed }: { issueId: string; claimed: boolean }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function claim() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/claim/${issueId}`, { method: "POST" });
      if (res.status === 401) {
        router.push(`/sign-in?callbackUrl=/explore`);
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        runId?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error ?? `Claim failed (HTTP ${res.status})`);
        return;
      }
      router.push(data.runId ? `/track/${data.runId}` : "/track");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-full min-w-0 space-y-2">
      <Button
        onClick={() => void claim()}
        disabled={busy || claimed}
        aria-busy={busy || undefined}
        data-testid="claim-button"
        className="min-h-(--target) scroll-mt-16"
      >
        {claimed ? "Claimed" : busy ? "Claiming…" : "Claim"}
      </Button>
      {error ? (
        <Alert
          variant="destructive"
          data-testid="claim-error"
          className="max-w-xs rounded-lg px-3 py-2 text-xs wrap-anywhere"
        >
          {error}
        </Alert>
      ) : null}
    </div>
  );
}
