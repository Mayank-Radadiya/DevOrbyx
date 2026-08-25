"use client";

import React, { useState, useTransition } from "react";
import { FileWarning, ShieldCheck, ShieldX } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

export interface LeakedSecretItem {
  id: string;
  commitSha: string;
  filePath: string;
  lineNumber: number;
  secretType: string;
  status: "open" | "resolved" | "false_positive";
  createdAt: string;
}

interface SecretsTableProps {
  orgId: string;
  repoId: string;
  initialSecrets: LeakedSecretItem[];
  canTriage: boolean;
}

const STATUS_VARIANT: Record<LeakedSecretItem["status"], "destructive" | "secondary" | "outline"> =
  {
    open: "destructive",
    resolved: "secondary",
    false_positive: "outline",
  };

/**
 * Task 130 — Leaked-secret findings table.
 *
 * Security invariant: no secret material is rendered anywhere in this component
 * (only type, location metadata, and short commit SHA) so screen sharing or a
 * shoulder-surf can never re-expose the credential.
 */
export function SecretsTable({ orgId, repoId, initialSecrets, canTriage }: SecretsTableProps) {
  const [secrets, setSecrets] = useState(initialSecrets);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const updateStatus = async (secretId: string, status: LeakedSecretItem["status"]) => {
    setError(null);
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/secrets`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ secretId, status }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || `HTTP ${res.status}`);
      }
      startTransition(() => {
        setSecrets((prev) => prev.map((s) => (s.id === secretId ? { ...s, status } : s)));
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update finding");
    }
  };

  if (secrets.length === 0) {
    return (
      <div
        className="flex flex-col items-center gap-3 rounded-xl border border-dashed p-10 text-center"
        data-testid="secrets-empty"
      >
        <ShieldCheck className="size-8 text-muted-foreground/50" />
        <p className="text-muted-foreground text-sm">
          No leaked secrets detected in pushed commits.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {error && (
        <p role="alert" className="text-destructive text-sm" data-testid="secrets-error">
          {error}
        </p>
      )}
      <div
        className="overflow-hidden rounded-xl border border-border/60"
        data-testid="secrets-table"
      >
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border/60 bg-muted/40 text-left text-muted-foreground">
              <th className="px-4 py-2.5 font-medium">Type</th>
              <th className="px-4 py-2.5 font-medium">Location</th>
              <th className="px-4 py-2.5 font-medium">Commit</th>
              <th className="px-4 py-2.5 font-medium">Status</th>
              {canTriage && <th className="px-4 py-2.5 text-right font-medium">Actions</th>}
            </tr>
          </thead>
          <tbody>
            {secrets.map((secret) => (
              <tr key={secret.id} className="border-b border-border/40 last:border-0">
                <td className="px-4 py-3">
                  <Badge variant={STATUS_VARIANT[secret.status]} className="font-mono text-xs">
                    <FileWarning className="mr-1 size-3" />
                    {secret.secretType}
                  </Badge>
                </td>
                <td
                  className="max-w-xs truncate px-4 py-3 font-mono text-xs"
                  title={secret.filePath}
                >
                  {secret.filePath}
                  <span className="text-muted-foreground">:{secret.lineNumber}</span>
                </td>
                <td className="px-4 py-3 font-mono text-xs">{secret.commitSha.slice(0, 7)}</td>
                <td className="px-4 py-3 capitalize">{secret.status.replace("_", "-")}</td>
                {canTriage && (
                  <td className="px-4 py-3">
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        data-testid={`resolve-${secret.id}`}
                        disabled={secret.status === "resolved"}
                        onClick={() => updateStatus(secret.id, "resolved")}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                          "hover:bg-accent disabled:pointer-events-none disabled:opacity-40"
                        )}
                      >
                        <ShieldCheck className="size-3.5" />
                        Resolved
                      </button>
                      <button
                        type="button"
                        data-testid={`false-positive-${secret.id}`}
                        disabled={secret.status === "false_positive"}
                        onClick={() => updateStatus(secret.id, "false_positive")}
                        className={cn(
                          "inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition-colors",
                          "hover:bg-accent disabled:pointer-events-none disabled:opacity-40"
                        )}
                      >
                        <ShieldX className="size-3.5" />
                        False Positive
                      </button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
