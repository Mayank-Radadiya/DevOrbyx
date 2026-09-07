"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  BarChart3,
  Bot,
  ExternalLink,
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
import { Badge } from "@/components/ui/badge";
import { RepoStatusBadge } from "@/components/repos/repo-status-badge";
import { CiFailuresList, type CiFailureSummary } from "@/components/repos/ci-failures-list";
import { RunStatusBadge } from "@/components/runs/run-status-badge";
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
  ingestionError?: string | null;
  updatedAt?: string;
}

export interface OpenIssueWithTriage {
  id: string;
  number: number;
  title: string;
  classification: string | null;
  difficulty: string | null;
  confidence: number | null;
}

export interface RecentRunSummary {
  id: string;
  status: string;
  createdAt: string;
}

interface RepoOverviewViewProps {
  org: OrgInfo;
  repo: RepoInfo;
  userRole: string;
  runCount: number;
  openIssueCount: number;
  openIssues?: OpenIssueWithTriage[];
  recentRuns?: RecentRunSummary[];
  ciFailures?: CiFailureSummary[];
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
  openIssues = [],
  recentRuns = [],
  ciFailures = [],
}: RepoOverviewViewProps) {
  const router = useRouter();
  const base = `/dashboard/${org.slug}/repos/${repo.id}`;
  const [title, setTitle] = useState("");
  const [starting, setStarting] = useState(false);
  const [reingesting, setReingesting] = useState(false);

  const canStart = repo.isActive && roleAtLeast(userRole, "contributor");
  const canReindex = roleAtLeast(userRole, "maintainer") && repo.ingestionStatus === "error";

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
        <a
          href={`https://github.com/${repo.fullName}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 font-mono text-2xl font-bold tracking-tight text-foreground hover:underline"
        >
          {repo.fullName}
          <ExternalLink className="size-4 text-muted-foreground" />
        </a>
        <RepoStatusBadge status={repo.ingestionStatus} />
        {!repo.isActive && (
          <span className="rounded-md border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive">
            Inactive
          </span>
        )}
        <span className="text-muted-foreground font-mono text-xs">
          branch: {repo.defaultBranch}
        </span>
        {repo.updatedAt && (
          <span className="text-muted-foreground font-mono text-xs">
            last indexed:{" "}
            {Number.isNaN(new Date(repo.updatedAt).getTime())
              ? "unknown"
              : new Date(repo.updatedAt).toLocaleString()}
          </span>
        )}
      </div>

      {repo.ingestionStatus === "error" && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm">
          <AlertCircle className="mt-0.5 size-4 shrink-0 text-destructive" />
          <div className="min-w-0 flex-1" data-testid="ingestion-error-detail">
            <p className="font-medium text-destructive">Last ingestion failed</p>
            <p className="mt-1 break-words text-muted-foreground">
              {repo.ingestionError || "Unknown ingestion error."}
            </p>
          </div>
        </div>
      )}

      <CiFailuresList failures={ciFailures} />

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

      {(openIssues.length > 0 || recentRuns.length > 0) && (
        <div className="grid gap-4 lg:grid-cols-2">
          {openIssues.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Open issues</CardTitle>
                <CardDescription>Latest synced issues with AI triage.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-2" data-testid="repo-open-issues">
                {openIssues.map((i) => (
                  <Link
                    key={i.id}
                    href={`${base}/issues/${i.id}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border/60 px-3 py-2 transition-colors hover:bg-accent"
                  >
                    <span className="min-w-0 flex-1 truncate text-sm">
                      <span className="mr-2 font-mono text-xs text-muted-foreground">
                        #{i.number}
                      </span>
                      {i.title}
                    </span>
                    <span className="flex shrink-0 items-center gap-1.5">
                      {i.classification && (
                        <Badge variant="outline" className="font-mono text-[11px] capitalize">
                          {i.classification}
                        </Badge>
                      )}
                      {i.difficulty && (
                        <Badge variant="outline" className="font-mono text-[11px] capitalize">
                          {i.difficulty}
                        </Badge>
                      )}
                      {typeof i.confidence === "number" && (
                        <Badge variant="outline" className="font-mono text-[11px]">
                          {Math.round(i.confidence * 100)}% conf
                        </Badge>
                      )}
                    </span>
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}

          {recentRuns.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Recent runs</CardTitle>
              </CardHeader>
              <CardContent className="space-y-2" data-testid="repo-recent-runs">
                {recentRuns.map((r) => (
                  <Link
                    key={r.id}
                    href={`${base}/runs/${r.id}`}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border/60 px-3 py-2 transition-colors hover:bg-accent"
                  >
                    <span className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">
                      {new Date(r.createdAt).toLocaleString()}
                    </span>
                    <RunStatusBadge status={r.status} />
                  </Link>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      )}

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
