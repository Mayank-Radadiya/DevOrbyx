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
 * Task 74 — repo-scope No-Go Zones + Blast Radius config.
 * Distinct feature from the org-level Custom Guardrails (PR-review rules).
 */
export function GuardrailsConfigView({
  orgId,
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
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/settings/no-go-zones`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filePattern: pattern.trim(),
          ...(reason.trim() ? { reason: reason.trim() } : {}),
        }),
      });
      const data = (await res.json()) as { zone?: NoGoZoneRow; error?: string };
      if (!res.ok) {
        toastManager.add({ title: "Could not add zone", description: data.error, type: "error" });
        return;
      }
      setZones((z) => [...z, data.zone!]);
      setPattern("");
      setReason("");
      toastManager.add({ title: "No-Go Zone added", type: "success" });
    } finally {
      setBusy(null);
    }
  }, [orgId, repoId, pattern, reason]);

  const deleteZone = useCallback(
    async (zoneId: string) => {
      setBusy(zoneId);
      try {
        const res = await fetch(
          `/api/orgs/${orgId}/repos/${repoId}/settings/no-go-zones/${zoneId}`,
          { method: "DELETE" }
        );
        if (!res.ok) {
          toastManager.add({ title: "Delete failed", type: "error" });
          return;
        }
        setZones((z) => z.filter((zone) => zone.id !== zoneId));
        toastManager.add({ title: "Zone deleted", type: "success" });
      } finally {
        setBusy(null);
      }
    },
    [orgId, repoId]
  );

  const saveBlastRadius = useCallback(async () => {
    setBusy("blast");
    try {
      const body = {
        maxFilesChanged: maxFiles ? Number(maxFiles) : null,
        maxLinesChanged: maxLines ? Number(maxLines) : null,
      };
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/settings/blast-radius`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json()) as { rule?: BlastRadiusRuleRow; error?: string };
      if (!res.ok) {
        toastManager.add({ title: "Save failed", description: data.error, type: "error" });
        return;
      }
      setRule(data.rule!);
      toastManager.add({ title: "Blast radius limits saved", type: "success" });
    } finally {
      setBusy(null);
    }
  }, [orgId, repoId, maxFiles, maxLines]);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldAlert className="size-4" />
            <span>No-Go Zones</span>
            <Badge variant="secondary" className="font-mono text-xs font-normal">
              {zones.length}
            </Badge>
          </CardTitle>
          <CardDescription>
            File globs the agent may never modify. Plans touching these are auto-rejected at Gate A.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {zones.length > 0 && (
            <ul className="space-y-2">
              {zones.map((zone) => (
                <li
                  key={zone.id}
                  className="flex items-center justify-between rounded-lg border border-border/60 p-3"
                >
                  <div className="min-w-0">
                    <p className="truncate font-mono text-sm text-foreground">{zone.filePattern}</p>
                    {zone.reason && (
                      <p className="text-muted-foreground truncate text-xs">{zone.reason}</p>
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
                      <Loader2 className="size-4 animate-spin" />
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
                value={pattern}
                onChange={(e) => setPattern(e.target.value)}
                placeholder="e.g. infra/migrations/**"
                maxLength={500}
                disabled={busy !== null}
              />
              <Input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Reason (optional)"
                maxLength={1000}
                disabled={busy !== null}
              />
              <Button onClick={() => void addZone()} disabled={busy !== null || !pattern.trim()}>
                {busy === "add" ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <Plus className="size-4" />
                )}
                <span>Add</span>
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Blast Radius Limits</CardTitle>
          <CardDescription>
            Cap how many files and lines a plan may touch. Leave blank for no limit.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              type="number"
              min={1}
              value={maxFiles}
              onChange={(e) => setMaxFiles(e.target.value)}
              placeholder="Max files changed"
              disabled={!canEdit || busy !== null}
            />
            <Input
              type="number"
              min={1}
              value={maxLines}
              onChange={(e) => setMaxLines(e.target.value)}
              placeholder="Max lines changed"
              disabled={!canEdit || busy !== null}
            />
            <Button onClick={() => void saveBlastRadius()} disabled={!canEdit || busy !== null}>
              {busy === "blast" ? (
                <Loader2 className="size-4 animate-spin" />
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
