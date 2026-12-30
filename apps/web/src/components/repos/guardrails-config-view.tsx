"use client";

import { useCallback, useState } from "react";
import { Loader2, Plus, ShieldAlert, Trash2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { toastManager } from "@/components/ui/toast";

export interface NoGoZoneRow {
  id: string;
  filePattern: string;
  reason: string | null;
  createdAt: string | Date;
}

export interface BlastRadiusRuleRow {
  id: string;
  maxFilesChanged: number | null;
  maxLinesChanged: number | null;
}

interface GuardrailsConfigViewProps {
  orgId: string;
  repoId: string;
  initialZones: NoGoZoneRow[];
  initialRule: BlastRadiusRuleRow | null;
  /** Org role of viewing user; server routes still enforce Maintainer+. */
  userRole: string;
}

/**
 * Task 74 — repo-scope No-go zones + Blast Radius config.
 * Distinct feature from the org-level Custom Guardrails (PR-review rules).
 */
export function GuardrailsConfigView({
  orgId: _orgId,
  repoId,
  initialZones,
  initialRule,
  userRole,
}: GuardrailsConfigViewProps) {
  const [zones, setZones] = useState<NoGoZoneRow[]>(initialZones);
  const [rule, setRule] = useState<BlastRadiusRuleRow | null>(initialRule);
  const [pattern, setPattern] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [maxFiles, setMaxFiles] = useState(rule?.maxFilesChanged?.toString() ?? "");
  const [maxLines, setMaxLines] = useState(rule?.maxLinesChanged?.toString() ?? "");

  const canEdit = userRole === "owner" || userRole === "maintainer";

  const addZone = useCallback(async () => {
    if (!pattern.trim()) return;
    setBusy("add");
    try {
      const updatedPatterns = [...zones.map((z) => z.filePattern), pattern.trim()];
      const res = await fetch(`/api/repos/${repoId}/settings/config`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          no_go_zones: updatedPatterns,
          title: `chore: add No-Go Zone ${pattern.trim()}`,
        }),
      });
      const data = (await res.json()) as { prUrl?: string; error?: string };
      if (!res.ok) {
        toastManager.add({
          title: "Could not propose zone update",
          description: data.error,
          type: "error",
        });
        return;
      }
      setZones((z) => [
        ...z,
        {
          id: crypto.randomUUID(),
          filePattern: pattern.trim(),
          reason: reason.trim() || null,
          createdAt: new Date().toISOString(),
        },
      ]);
      setPattern("");
      setReason("");
      toastManager.add({
        title: "Configuration update proposed!",
        description: data.prUrl ? `Pull request created: ${data.prUrl}` : "Pull request created.",
        type: "success",
        ...(data.prUrl
          ? {
              action: {
                label: "View PR",
                onClick: () => window.open(data.prUrl, "_blank"),
              },
            }
          : {}),
      });
    } finally {
      setBusy(null);
    }
  }, [repoId, zones, pattern, reason]);

  const deleteZone = useCallback(
    async (zoneId: string) => {
      setBusy(zoneId);
      try {
        const remaining = zones.filter((z) => z.id !== zoneId);
        const updatedPatterns = remaining.map((z) => z.filePattern);
        const res = await fetch(`/api/repos/${repoId}/settings/config`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            no_go_zones: updatedPatterns,
            title: "chore: remove No-Go Zone pattern",
          }),
        });
        const data = (await res.json()) as { prUrl?: string; error?: string };
        if (!res.ok) {
          toastManager.add({
            title: "Could not propose zone deletion",
            description: data.error,
            type: "error",
          });
          return;
        }
        setZones(remaining);
        toastManager.add({
          title: "Configuration update proposed!",
          description: data.prUrl ? `Pull request created: ${data.prUrl}` : "Pull request created.",
          type: "success",
          ...(data.prUrl
            ? {
                action: {
                  label: "View PR",
                  onClick: () => window.open(data.prUrl, "_blank"),
                },
              }
            : {}),
        });
      } finally {
        setBusy(null);
      }
    },
    [repoId, zones]
  );

  const saveBlastRadius = useCallback(async () => {
    setBusy("blast");
    try {
      const body = {
        blast_radius: {
          max_files: maxFiles ? Number(maxFiles) : null,
          max_lines: maxLines ? Number(maxLines) : null,
        },
        title: "chore: update blast radius limits in .devorbit.yml",
      };
      const res = await fetch(`/api/repos/${repoId}/settings/config`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { prUrl?: string; error?: string };
      if (!res.ok) {
        toastManager.add({
          title: "Could not propose blast radius update",
          description: data.error,
          type: "error",
        });
        return;
      }
      setRule({
        id: rule?.id || crypto.randomUUID(),
        maxFilesChanged: maxFiles ? Number(maxFiles) : null,
        maxLinesChanged: maxLines ? Number(maxLines) : null,
      });
      toastManager.add({
        title: "Configuration update proposed!",
        description: data.prUrl ? `Pull request created: ${data.prUrl}` : "Pull request created.",
        type: "success",
        ...(data.prUrl
          ? {
              action: {
                label: "View PR",
                onClick: () => window.open(data.prUrl, "_blank"),
              },
            }
          : {}),
      });
    } finally {
      setBusy(null);
    }
  }, [repoId, rule, maxFiles, maxLines]);

  return (
    <div className="space-y-6">
      <Card variant="outline">
        <CardHeader className="p-4">
          <CardTitle className="flex items-center gap-2">
            <ShieldAlert className="size-4" />
            <span>No-go zones</span>
            <Badge variant="secondary" className="font-mono text-xs font-normal">
              {zones.length}
            </Badge>
          </CardTitle>
          <CardDescription>
            File globs the agent may never modify. Plans touching these are auto-rejected at Gate A.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {zones.length === 0 ? (
            <p className="text-ui text-text-muted">No repository paths are excluded.</p>
          ) : (
            <ul className="divide-y divide-hairline border-y border-hairline">
              {zones.map((zone) => (
                <li key={zone.id} className="flex items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="wrap-anywhere font-mono text-sm text-foreground">
                      {zone.filePattern}
                    </p>
                    {zone.reason && (
                      <p className="text-muted-foreground wrap-anywhere text-caption">
                        {zone.reason}
                      </p>
                    )}
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => void deleteZone(zone.id)}
                    disabled={!canEdit || busy !== null}
                    aria-label={`Delete ${zone.filePattern}`}
                  >
                    {busy === zone.id ? (
                      <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
                    ) : (
                      <Trash2 className="size-4" />
                    )}
                  </Button>
                </li>
              ))}
            </ul>
          )}

          {canEdit && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                aria-label="File pattern"
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                placeholder="e.g. infra/migrations/**"
                maxLength={500}
                disabled={busy !== null}
              />
              <Input
                aria-label="Reason"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason (optional)"
                maxLength={1000}
                disabled={busy !== null}
              />
              <Button onClick={() => void addZone()} disabled={busy !== null || !pattern.trim()}>
                {busy === "add" ? (
                  <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
                ) : (
                  <Plus className="size-4" />
                )}
                <span>Add</span>
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card variant="outline">
        <CardHeader className="p-4">
          <CardTitle>Blast radius limits</CardTitle>
          <CardDescription>
            Cap how many files and lines a plan may touch. Leave blank for no limit.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              type="number"
              min={1}
              aria-label="Maximum files changed"
              value={maxFiles}
              onChange={(e) => setMaxFiles(e.target.value)}
              placeholder="Max files changed"
              disabled={!canEdit || busy !== null}
            />
            <Input
              type="number"
              min={1}
              aria-label="Maximum lines changed"
              value={maxLines}
              onChange={(e) => setMaxLines(e.target.value)}
              placeholder="Max lines changed"
              disabled={!canEdit || busy !== null}
            />
            <Button onClick={() => void saveBlastRadius()} disabled={!canEdit || busy !== null}>
              {busy === "blast" ? (
                <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
              ) : (
                <Plus className="size-4" />
              )}
              <span>Save</span>
            </Button>
          </div>
          {rule && (
            <p className="text-muted-foreground text-xs">
              Current limits:{" "}
              {rule.maxFilesChanged == null && rule.maxLinesChanged == null
                ? "none"
                : [
                    rule.maxFilesChanged != null ? `${rule.maxFilesChanged} files` : null,
                    rule.maxLinesChanged != null ? `${rule.maxLinesChanged} lines` : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
