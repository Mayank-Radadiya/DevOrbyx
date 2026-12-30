"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Loader2, ShieldOff, Unplug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { toastManager } from "@/components/ui/toast";

interface RepoDangerZoneProps {
  orgId: string;
  slug: string;
  repoId: string;
  canManage: boolean;
}

export function RepoDangerZone({ orgId, slug, repoId, canManage }: RepoDangerZoneProps) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);

  const clearBlastRadius = async () => {
    if (!canManage || busy) return;
    if (!window.confirm("Clear blast-radius limits for this repository?")) return;
    setBusy("blast-radius");
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/settings/blast-radius`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ maxFilesChanged: null, maxLinesChanged: null }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toastManager.add({
          title: "Could not clear limits",
          description: data.error ?? "Unexpected error.",
          type: "error",
        });
        return;
      }
      toastManager.add({ title: "Blast-radius limits cleared", type: "success" });
    } catch (err: unknown) {
      toastManager.add({
        title: "Could not clear limits",
        description: err instanceof Error ? err.message : "Network error.",
        type: "error",
      });
    } finally {
      setBusy(null);
    }
  };

  const disconnectRepo = async () => {
    if (!canManage || busy) return;
    if (
      !window.confirm(
        "Disconnect this repository? Agents will stop processing its issues and pull requests."
      )
    ) {
      return;
    }
    setBusy("disconnect");
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}`, { method: "DELETE" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toastManager.add({
          title: "Disconnection failed",
          description: data.error ?? "Could not disconnect repository.",
          type: "error",
        });
        return;
      }
      toastManager.add({ title: "Repository disconnected", type: "success" });
      router.push(`/dashboard/${slug}/repos`);
    } catch (err: unknown) {
      setBusy(null);
      toastManager.add({
        title: "Disconnection failed",
        description: err instanceof Error ? err.message : "Network error.",
        type: "error",
      });
    }
  };

  if (!canManage) {
    return (
      <Card variant="outline" data-testid="danger-zone">
        <CardContent className="pt-6 text-muted-foreground text-sm">
          Maintainer access required to change these settings.
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4" data-testid="danger-zone">
      <p className="flex items-center gap-2 rounded-md bg-tint-danger p-3 text-ui text-danger">
        <AlertTriangle className="size-4" />
        Irreversible or disruptive actions — proceed with care.
      </p>

      <Card variant="outline">
        <CardHeader className="p-4">
          <CardTitle className="text-section leading-tight">Blast-radius limits</CardTitle>
          <CardDescription>
            Removes the max files / lines guardrail so future plans have no size cap.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4 pb-4">
          <Button
            variant="outline"
            onClick={clearBlastRadius}
            disabled={busy !== null}
            data-testid="clear-blast-radius-button"
          >
            {busy === "blast-radius" ? (
              <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
            ) : (
              <ShieldOff className="size-4" />
            )}
            Clear blast-radius limits
          </Button>
        </CardContent>
      </Card>

      <Card variant="outline">
        <CardHeader className="p-4">
          <CardTitle className="text-section leading-tight">Disconnect repository</CardTitle>
          <CardDescription>
            Deactivates the repo: agents stop processing new issues and PRs.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4 pb-4">
          <Button
            variant="destructive"
            onClick={disconnectRepo}
            disabled={busy !== null}
            data-testid="disconnect-repo-button"
          >
            {busy === "disconnect" ? (
              <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
            ) : (
              <Unplug className="size-4" />
            )}
            Disconnect repository
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
