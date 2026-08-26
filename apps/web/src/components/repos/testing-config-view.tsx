"use client";

import { useState } from "react";
import { Loader2, Save } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toastManager } from "@/components/ui/toast";

interface TestingConfigViewProps {
  orgId: string;
  repoId: string;
  initialTestCommand: string | null;
  initialLintCommand: string | null;
  canEdit: boolean;
}

/**
 * Task 95/96 — repo test/lint command configuration (Task 97 consumes these
 * inside the sandbox after execution). Empty value clears the stored command.
 */
export function TestingConfigView({
  orgId,
  repoId,
  initialTestCommand,
  initialLintCommand,
  canEdit,
}: TestingConfigViewProps) {
  const [testCommand, setTestCommand] = useState(initialTestCommand ?? "");
  const [lintCommand, setLintCommand] = useState(initialLintCommand ?? "");
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch(`/api/orgs/${orgId}/repos/${repoId}/settings/testing`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          testCommand: testCommand.trim() || null,
          lintCommand: lintCommand.trim() || null,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toastManager.add({ title: "Save failed", description: data.error, type: "error" });
        return;
      }
      toastManager.add({
        title: "Testing commands saved",
        description: "Runs will execute these in the sandbox.",
        type: "success",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Testing commands</CardTitle>
        <CardDescription>
          Enter the commands to run linting and tests (e.g., `npm run lint`, `npm test`). Executed
          inside the run sandbox before a PR is opened.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="test-command" className="text-xs font-medium text-muted-foreground">
              Test command
            </label>
            <Input
              id="test-command"
              value={testCommand}
              onChange={(e) => setTestCommand(e.target.value)}
              placeholder="npm test"
              maxLength={500}
              disabled={!canEdit || saving}
              className="font-mono text-xs"
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="lint-command" className="text-xs font-medium text-muted-foreground">
              Lint command
            </label>
            <Input
              id="lint-command"
              value={lintCommand}
              onChange={(e) => setLintCommand(e.target.value)}
              placeholder="npm run lint"
              maxLength={500}
              disabled={!canEdit || saving}
              className="font-mono text-xs"
            />
          </div>
        </div>
        <Button onClick={() => void save()} disabled={!canEdit || saving}>
          {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
          <span>Save</span>
        </Button>
      </CardContent>
    </Card>
  );
}
