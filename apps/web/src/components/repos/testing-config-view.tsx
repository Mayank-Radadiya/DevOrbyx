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
  orgId: _orgId,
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
      const res = await fetch(`/api/repos/${repoId}/settings/config`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          testing: {
            test_command: testCommand.trim() || null,
            lint_command: lintCommand.trim() || null,
          },
          title: "chore: update testing commands in .devorbit.yml",
        }),
      });
      const data = (await res.json()) as { prUrl?: string; error?: string };
      if (!res.ok) {
        toastManager.add({
          title: "Could not propose testing update",
          description: data.error,
          type: "error",
        });
        return;
      }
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
      setSaving(false);
    }
  };

  return (
    <Card variant="outline">
      <CardHeader className="p-4">
        <CardTitle className="text-section leading-tight">Testing commands</CardTitle>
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
          {saving ? (
            <Loader2 className="size-4 animate-spin motion-reduce:animate-none" />
          ) : (
            <Save className="size-4" />
          )}
          <span>Save</span>
        </Button>
      </CardContent>
    </Card>
  );
}
