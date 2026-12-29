"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, MessageSquare } from "lucide-react";
import type { OrgRole } from "@/db";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";

export interface SlackInstallationInfo {
  teamName: string;
  defaultChannelId: string | null;
  defaultChannelName: string | null;
}

export interface SlackIntegrationCardProps {
  orgId: string;
  currentUserRole: OrgRole;
  installation: SlackInstallationInfo | null;
}

interface SlackChannel {
  id: string;
  name: string;
}

/**
 * Slack Integration Settings Card (Task 175).
 *
 * Connection surface for Task 174's bot and Task 176's webhook handler:
 * - Unconnected (owner): "Connect Slack" links to the OAuth start route,
 *   which enforces owner-only before redirecting to Slack consent.
 * - Connected: workspace confirmation with team name, channel-mapping
 *   picker (which channel approval requests post to), and Disconnect.
 * - Non-owners see read-only state.
 */
export function SlackIntegrationCard({
  orgId,
  currentUserRole,
  installation,
}: SlackIntegrationCardProps) {
  const isConnected = installation !== null;
  const canManage = currentUserRole === "owner";
  const [channels, setChannels] = useState<SlackChannel[]>([]);
  const [channelId, setChannelId] = useState(installation?.defaultChannelId ?? "");
  const [loadingChannels, setLoadingChannels] = useState(false);
  const [saving, setSaving] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isConnected || !canManage) return;
    let cancelled = false;
    setLoadingChannels(true);
    fetch(`/api/orgs/${orgId}/slack/channels`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((data: { success: boolean; data: { channels: SlackChannel[] } }) => {
        if (!cancelled) setChannels(data.data.channels ?? []);
      })
      .catch(() => {
        if (!cancelled) setError("Could not load Slack channels.");
      })
      .finally(() => {
        if (!cancelled) setLoadingChannels(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isConnected, canManage, orgId]);

  async function saveChannel(next: string) {
    setChannelId(next);
    setSaving(true);
    setError(null);
    try {
      const name = channels.find((c) => c.id === next)?.name;
      const res = await fetch(`/api/orgs/${orgId}/slack/channels`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ channel_id: next, channel_name: name }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
    } catch {
      setError("Could not save the default channel.");
    } finally {
      setSaving(false);
    }
  }

  async function disconnect() {
    setDisconnecting(true);
    setError(null);
    try {
      const res = await fetch(`/api/orgs/${orgId}/slack/disconnect`, { method: "POST" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      window.location.reload();
    } catch {
      setError("Could not disconnect Slack.");
      setDisconnecting(false);
    }
  }

  return (
    <Card variant="outline" className="border-border" data-slot="slack-integration-card">
      <CardHeader className="pb-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MessageSquare className="size-5 text-foreground" />
            <CardTitle className="text-lg font-semibold">Slack Integration</CardTitle>
          </div>
          {isConnected ? (
            <Badge variant="success">
              <CheckCircle2 className="size-3" />
              Connected
            </Badge>
          ) : (
            <Badge variant="secondary" className="font-normal text-muted-foreground">
              Not Connected
            </Badge>
          )}
        </div>
        <CardDescription>
          Post approval requests as Block Kit messages with Approve / Reject buttons, and control
          runs with /devorbit slash commands.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {isConnected && installation ? (
          <div className="flex flex-col gap-4 rounded-lg border border-border bg-background p-4">
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">
                Connected workspace: {installation.teamName}
              </p>
              <p className="text-xs text-muted-foreground">
                Approval requests post to the default channel below.
              </p>
            </div>
            {canManage ? (
              <>
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <Select
                    value={channelId || undefined}
                    onValueChange={saveChannel}
                    disabled={loadingChannels || saving}
                  >
                    <SelectTrigger aria-label="Default Slack channel">
                      <SelectValue
                        placeholder={loadingChannels ? "Loading channels…" : "Pick a channel"}
                      />
                    </SelectTrigger>
                    <SelectContent>
                      {channels.map((c) => (
                        <SelectItem key={c.id} value={c.id}>
                          #{c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button variant="outline" onClick={disconnect} disabled={disconnecting}>
                    {disconnecting ? "Disconnecting…" : "Disconnect"}
                  </Button>
                </div>
                {saving && <p className="text-xs text-muted-foreground">Saving…</p>}
              </>
            ) : (
              <p className="text-xs text-muted-foreground">
                Posting to {installation.defaultChannelName ?? "the default channel"}. Only owners
                can change Slack settings.
              </p>
            )}
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
          </div>
        ) : canManage ? (
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-border bg-background p-4">
            <div className="space-y-1">
              <p className="text-sm font-medium text-foreground">Connect your Slack workspace</p>
              <p className="text-xs text-muted-foreground">
                You will be redirected to Slack to authorize the DevOrbyx app.
              </p>
            </div>
            <Button
              render={<a href={`/api/slack/oauth/start?orgId=${encodeURIComponent(orgId)}`} />}
            >
              Connect Slack
            </Button>
          </div>
        ) : (
          <div className="rounded-lg border border-border bg-background p-4 text-sm text-muted-foreground">
            Slack is not connected. Contact an org owner.
          </div>
        )}
      </CardContent>
    </Card>
  );
}
