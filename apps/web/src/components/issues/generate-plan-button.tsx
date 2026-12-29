"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

export function GeneratePlanButton({
  orgId,
  slug,
  repoId,
  issueId,
  title,
  body,
}: {
  orgId: string;
  slug: string;
  repoId: string;
  issueId: string;
  title: string;
  body: string;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ issueId, title, body }),
      });
      const json = (await res.json().catch(() => null)) as { runId?: string } | null;
      if (!res.ok || !json?.runId) {
        setError("Could not start run.");
        setBusy(false);
        return;
      }
      router.push(`/dashboard/${slug}/repos/${repoId}/runs/${json.runId}`);
    } catch {
      setError("Could not start run.");
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button onClick={() => void start()} disabled={busy} data-testid="generate-plan-button">
        {busy ? (
          <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
        ) : (
          <Sparkles className="size-4" />
        )}
        Generate plan
      </Button>
      {error ? (
        <p role="alert" className="text-ui text-danger" data-testid="generate-plan-error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
