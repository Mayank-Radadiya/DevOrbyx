"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ExternalLink, Loader2 } from "lucide-react";
import { PageHeader } from "@/components/redesign/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { RepoStatusBadge } from "@/components/repos/repo-status-badge";
import { CiFailuresList, type CiFailureSummary } from "@/components/repos/ci-failures-list";
import { toastManager } from "@/components/ui/toast";
import { QuickStartRun } from "@/components/runs/quick-start-run";
import { RepoOverviewActivity } from "./repo-overview-activity";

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
  const [reingesting, setReingesting] = useState(false);

  const canStart = repo.isActive && roleAtLeast(userRole, "contributor");
  const canReindex = roleAtLeast(userRole, "maintainer") && repo.ingestionStatus === "error";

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

  return (
    <div className="mx-auto grid w-full min-w-0 max-w-6xl gap-6 px-4 py-6 sm:px-8">
      <PageHeader
        title={repo.fullName}
        description={
          <>
            <code>{repo.defaultBranch}</code> default branch
          </>
        }
        action={
          canStart && (
            <QuickStartRun orgId={org.id} repoId={repo.id} basePath={`${base}/runs`} primary />
          )
        }
      />
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 text-caption text-text-muted">
        <RepoStatusBadge status={repo.ingestionStatus} />
        {!repo.isActive && <Badge variant="destructive">Inactive</Badge>}
        {repo.updatedAt && (
          <span>
            Last indexed{" "}
            {Number.isNaN(Date.parse(repo.updatedAt))
              ? "unknown"
              : new Intl.DateTimeFormat("en", { dateStyle: "medium", timeZone: "UTC" }).format(
                  new Date(repo.updatedAt)
                )}
          </span>
        )}
        <a
          href={`https://github.com/${repo.fullName}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex min-h-(--target) items-center gap-1.5 rounded-md text-primary hover:underline"
        >
          View on GitHub <ExternalLink aria-hidden="true" className="size-3.5" />
        </a>
      </div>

      {repo.ingestionStatus === "error" && (
        <Alert variant="destructive" data-testid="ingestion-error-detail">
          <AlertTitle>Last ingestion failed</AlertTitle>
          <AlertDescription className="wrap-anywhere">
            {repo.ingestionError || "Unknown ingestion error."}
          </AlertDescription>
          {canReindex && (
            <Button
              className="mt-2 w-fit"
              variant="outline"
              onClick={() => void reingest()}
              disabled={reingesting}
            >
              {reingesting && <Loader2 aria-hidden="true" className="motion-safe:animate-spin" />}
              Retry Ingestion
            </Button>
          )}
        </Alert>
      )}

      <CiFailuresList failures={ciFailures} />
      <RepoOverviewActivity {...{ base, openIssueCount, runCount, openIssues, recentRuns }} />
      <nav
        aria-label="Repository tools"
        className="flex flex-wrap gap-x-5 border-t border-hairline pt-2"
      >
        {[
          ["remediations", "Remediations"],
          ["analytics", "Analytics"],
          ["ask", "Ask Project"],
          ["chat", "Chat"],
          ["settings", "Settings"],
        ].map(([path, label]) => (
          <Link
            key={path}
            href={`${base}/${path}`}
            className="inline-flex min-h-(--target) items-center rounded-sm text-caption text-text-muted hover:text-text hover:underline"
          >
            {label}
          </Link>
        ))}
      </nav>
    </div>
  );
}
