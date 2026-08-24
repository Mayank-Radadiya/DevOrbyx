"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BarChart3,
  Bot,
  GitPullRequest,
  Loader2,
  MessageCircle,
  RefreshCw,
  ScrollText,
  Settings,
  Wrench,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { RepoStatusBadge } from "@/components/repos/repo-status-badge";
import { toastManager } from "@/components/ui/toast";

interface OrgInfo {
  id: string;
  name: string;
  slug: string;
}

interface RepoInfo {
  id: string;
  fullName: string;
  defaultBranch: string;
  isActive: boolean;
  ingestionStatus: string;
}

interface RepoOverviewViewProps {
  org: OrgInfo;
  repo: RepoInfo;
  userRole: string;
  runCount: number;
  openIssueCount: number;
}

type Role = "owner" | "maintainer" | "contributor" | "viewer";

const ROLE_RANK: Record<Role, number> = {
  viewer: 0,
  contributor: 1,
  maintainer: 2,
  owner: 3,
};

function roleAtLeast(role: string, min: Role): boolean {
  const r = ROLE_RANK[role as Role];
  return r !== undefined && r >= ROLE_RANK[min];
}

/**
 * Task 120 — repository detail hub: status, quick stats, section links,
 * start-run (contributor+) and re-ingestion (maintainer+).
 */
export function RepoOverviewView({
  org,
  repo,
  userRole,
  runCount,
  openIssueCount,
}: RepoOverviewViewProps) {
  const router = useRouter();
  const base = `/dashboard/${org.slug}/repos/${repo.id}`;
  const [title, setTitle] = useState("");
  const [starting, setStarting] = useState(false);
  const [reingesting, setReingesting] = useState(false);

  const canStart = repo.isActive && roleAtLeast(userRole, "contributor");
  const canReindex = roleAtLeast(userRole, "maintainer");

  const start = async () => {
    if (!title.trim()) return;
    setStarting(true);
    try {
      const res = await fetch(`/api/orgs/${org.id}/repos/${repo.id}/runs`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim() }),
      });
      const data = (await res.json()) as { runId?: string; error?: string };
      if (!res.ok || !data.runId) {
        toastManager.add({ title: "Could not start run", description: data.error, type: "error" });
        return;
      }
      router.push(`${base}/runs/${data.runId}`);
    } finally {
      setStarting(false);
    }
  };

  const reingest = async () => {
    setReingesting(true);
    try {
      const res = await fetch(`/api/orgs/${org.id}/repos/${repo.id}/index`, { method: "POST" });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toastManager.add({
          title: "Re-ingestion failed",
          description: data.error,
          type: "error",
        });
        return;
      }
      toastManager.add({ title: "Re-ingestion started", type: "success" });
      router.refresh();
    } finally {
      setReingesting(false);
    }
  };

  const sections = [
    { href: `${base}/runs`, icon: Bot, label: "Agent Runs", hint: `${runCount} total` },
    { href: `${base}/issues`, icon: ScrollText, label: "Issues", hint: `${openIssueCount} open` },
    { href: `${base}/remediations`, icon: Wrench, label: "Remediations", hint: null },
    { href: `${base}/analytics`, icon: BarChart3, label: "Analytics", hint: null },
    { href: `${base}/ask`, icon: GitPullRequest, label: "Ask Project", hint: null },
    { href: `${base}/chat`, icon: MessageCircle, label: "Chat", hint: null },
    { href: `${base}/settings`, icon: Settings, label: "Settings", hint: null },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="font-mono text-2xl font-bold tracking-tight text-foreground">
          {repo.fullName}
        </h1>
        <RepoStatusBadge status={repo.ingestionStatus} />
        {!repo.isActive && (
          <span className="rounded-md border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive">
            Inactive
          </span>
        )}
        <span className="text-muted-foreground font-mono text-xs">
          branch: {repo.defaultBranch}
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {sections.map(({ href, icon: Icon, label, hint }) => (
          <Link
            key={href}
            href={href}
            className="group rounded-lg border border-border/60 bg-card transition-colors hover:bg-muted/40"
          >
            <div className="flex items-center gap-3 p-4">
              <Icon className="size-5 text-muted-foreground group-hover:text-foreground" />
              <div>
                <p className="font-medium text-foreground">{label}</p>
                {hint && <p className="text-muted-foreground text-xs">{hint}</p>}
              </div>
            </div>
          </Link>
        ))}
      </div>

      {canStart && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Start an AI run</CardTitle>
            <CardDescription>
              Describe the change; the agent drafts a work plan for your approval.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex gap-3">
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Fix flaky auth test"
              maxLength={500}
              onKeyDown={(e) => e.key === "Enter" && void start()}
              disabled={starting}
            />
            <Button onClick={() => void start()} disabled={starting || !title.trim()}>
              {starting ? <Loader2 className="size-4 animate-spin" /> : <Bot className="size-4" />}
              <span>Start</span>
            </Button>
          </CardContent>
        </Card>
      )}

      {canReindex && (
        <div className="flex items-center gap-3 rounded-lg border border-border/60 p-4">
          <RefreshCw className="size-4 text-muted-foreground" />
          <p className="text-muted-foreground flex-1 text-sm">
            Re-index this repository&apos;s code to refresh Project Brain context.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void reingest()}
            disabled={reingesting}
          >
            {reingesting && <Loader2 className="size-4 animate-spin" />}
            Retry Ingestion
          </Button>
        </div>
      )}
    </div>
  );
}
