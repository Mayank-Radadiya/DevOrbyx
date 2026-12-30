"use client";

import React, { useState, useTransition } from "react";
import { ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Alert } from "@/components/ui/alert";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { FindingActions } from "@/components/dependencies/finding-actions";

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

const STATUS = {
  open: { label: "Open", variant: "error" },
  resolved: { label: "Resolved", variant: "success" },
  false_positive: { label: "False positive", variant: "outline" },
} as const;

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
        className="flex flex-col items-center gap-3 rounded-xl border border-hairline bg-panel px-4 py-8 text-center"
        data-testid="secrets-empty"
      >
        <ShieldCheck aria-hidden="true" className="size-5 text-success" />
        <p className="text-muted-foreground text-sm">
          No leaked secrets detected in pushed commits.
        </p>
      </div>
    );
  }

  return (
    <div className="min-w-0 space-y-3">
      {error && (
        <Alert variant="destructive" data-testid="secrets-error">
          {error}
        </Alert>
      )}
      <div
        className="min-w-0 rounded-xl border border-hairline bg-panel"
        data-testid="secrets-table"
      >
        <Table aria-label="Secret findings" className="table-fixed">
          <TableHeader className="bg-surface">
            <TableRow className="hover:bg-transparent">
              <TableHead className="whitespace-normal">Finding / location</TableHead>
              <TableHead className="hidden w-24 sm:table-cell">Commit</TableHead>
              <TableHead className="w-28">Status</TableHead>
              {canTriage && (
                <TableHead className="w-14">
                  <span className="sr-only">Actions</span>
                </TableHead>
              )}
            </TableRow>
          </TableHeader>
          <TableBody>
            {secrets.map((secret) => {
              const commit = secret.commitSha.slice(0, 7);
              const status = STATUS[secret.status];
              return (
                <TableRow key={secret.id}>
                  <TableCell className="whitespace-normal wrap-anywhere leading-normal">
                    <p className="font-medium">{secret.secretType}</p>
                    <code className="text-caption text-text-muted">
                      {secret.filePath}:{secret.lineNumber}
                    </code>
                    <p className="font-mono text-caption text-text-muted sm:hidden">{commit}</p>
                  </TableCell>
                  <TableCell className="hidden font-mono text-caption text-text-muted sm:table-cell">
                    {commit}
                  </TableCell>
                  <TableCell>
                    <Badge variant={status.variant}>{status.label}</Badge>
                  </TableCell>
                  {canTriage && (
                    <TableCell className="text-right">
                      <FindingActions
                        label={`Actions for ${secret.secretType} at ${secret.filePath}:${secret.lineNumber}`}
                        status={secret.status}
                        actions={[
                          { value: "resolved", label: "Resolved", testId: `resolve-${secret.id}` },
                          {
                            value: "false_positive",
                            label: "False positive",
                            testId: `false-positive-${secret.id}`,
                          },
                        ]}
                        onChange={(nextStatus) => void updateStatus(secret.id, nextStatus)}
                      />
                    </TableCell>
                  )}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
