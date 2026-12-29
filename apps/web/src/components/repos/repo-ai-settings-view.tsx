"use client";

import { useState, useTransition } from "react";
import { Bot, GitPullRequest, Loader2 } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { handleApiError } from "@/lib/utils/error-handler";

interface RepoAISettingsViewProps {
  orgId: string;
  repoId: string;
  canManage: boolean;
  aiIssueTriageEnabled: boolean;
  aiPrReviewEnabled: boolean;
}

export function RepoAISettingsView({
  orgId,
  repoId,
  canManage,
  aiIssueTriageEnabled: initialTriageEnabled,
  aiPrReviewEnabled: initialPrReviewEnabled,
}: RepoAISettingsViewProps) {
  const [triageEnabled, setTriageEnabled] = useState(initialTriageEnabled);
  const [prReviewEnabled, setPrReviewEnabled] = useState(initialPrReviewEnabled);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  async function updateSetting(
    key: "aiIssueTriageEnabled" | "aiPrReviewEnabled",
    enabled: boolean
  ) {
    setError(null);
    const previous = key === "aiIssueTriageEnabled" ? triageEnabled : prReviewEnabled;
    if (key === "aiIssueTriageEnabled") setTriageEnabled(enabled);
    else setPrReviewEnabled(enabled);
    const rollback = () => {
      if (key === "aiIssueTriageEnabled") setTriageEnabled(previous);
      else setPrReviewEnabled(previous);
    };

    let res: Response;
    try {
      res = await fetch(`/api/orgs/${orgId}/repos/${repoId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ [key]: enabled }),
      });
    } catch {
      rollback();
      setError(await handleApiError("Failed to update setting"));
      return;
    }

    if (!res.ok) {
      rollback();
      setError(await handleApiError("Failed to update setting", res));
    }
  }

  function handleToggle(key: "aiIssueTriageEnabled" | "aiPrReviewEnabled", checked: boolean) {
    startTransition(() => {
      void updateSetting(key, checked);
    });
  }

  return (
    <div className="space-y-4">
      <Card variant="outline">
        <CardHeader className="p-4">
          <CardTitle className="flex items-center gap-2">
            <Bot className="size-4 text-text-muted" />
            AI issue triage
          </CardTitle>
          <CardDescription>
            Automatically classify newly opened issues, apply labels, and post an initial response
            comment.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4 pb-4">
          <div className="flex items-center justify-between gap-4">
            <Label htmlFor="ai-triage-toggle" className="text-sm font-normal text-muted-foreground">
              {triageEnabled ? "Enabled" : "Disabled"} — new issues will
              {triageEnabled ? "" : " not"} be triaged automatically.
            </Label>
            <div className="flex items-center gap-2">
              {isPending && (
                <Loader2 className="size-4 animate-spin motion-reduce:animate-none text-muted-foreground" />
              )}
              <Switch
                id="ai-triage-toggle"
                checked={triageEnabled}
                onCheckedChange={
                  canManage ? (checked) => handleToggle("aiIssueTriageEnabled", checked) : undefined
                }
                disabled={!canManage || isPending}
              />
            </div>
          </div>
          {!canManage && (
            <p className="mt-3 text-muted-foreground text-xs">
              Only maintainers and owners can change this setting.
            </p>
          )}
          {error && (
            <p role="alert" className="mt-3 text-danger text-ui">
              {error}
            </p>
          )}
        </CardContent>
      </Card>

      <Card variant="outline">
        <CardHeader className="p-4">
          <CardTitle className="flex items-center gap-2">
            <GitPullRequest className="size-4 text-text-muted" />
            AI pull request review
          </CardTitle>
          <CardDescription>
            Automatically review new pull requests and post an AI-generated review with a verdict.
          </CardDescription>
        </CardHeader>
        <CardContent className="px-4 pb-4">
          <div className="flex items-center justify-between gap-4">
            <Label
              htmlFor="ai-pr-review-toggle"
              className="text-sm font-normal text-muted-foreground"
            >
              {prReviewEnabled ? "Enabled" : "Disabled"} — pull requests will
              {prReviewEnabled ? "" : " not"} be reviewed automatically.
            </Label>
            <div className="flex items-center gap-2">
              {isPending && (
                <Loader2 className="size-4 animate-spin motion-reduce:animate-none text-muted-foreground" />
              )}
              <Switch
                id="ai-pr-review-toggle"
                checked={prReviewEnabled}
                onCheckedChange={
                  canManage ? (checked) => handleToggle("aiPrReviewEnabled", checked) : undefined
                }
                disabled={!canManage || isPending}
              />
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
