"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
  Building2,
  GitBranch,
  GitFork,
  Search,
  ArrowUpRight,
  Trash2,
  Radio,
  Plus,
  RefreshCw,
  ExternalLink,
  ShieldAlert,
} from "lucide-react";
import type { OrgRole, Repo } from "@/db";
import type { AvailableRepo } from "@/lib/validations/repo";
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from "@/components/ui/card";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogPortal,
  AlertDialogBackdrop,
  AlertDialogViewport,
  AlertDialogPopup,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogClose,
} from "@/components/ui/alert-dialog";
import { toastManager } from "@/components/ui/toast";
import { Spinner } from "@/components/ui/spinner";
import { RepoStatusBadge } from "./repo-status-badge";

function GitHubIcon({ className }: { className?: string }) {
  return (
    <svg
      className={className || "size-4"}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0112 6.844c.85.004 1.705.115 2.504.337 1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0022 12.017C22 6.484 17.522 2 12 2z"
      />
    </svg>
  );
}

export interface RepoConnectViewProps {
  orgId: string;
  orgSlug: string;
  orgName: string;
  githubInstallationId: string | null | undefined;
  currentUserRole: OrgRole;
  pollingIntervalMs?: number;
}

export function RepoConnectView({
  orgId,
  orgSlug,
  orgName,
  githubInstallationId,
  currentUserRole,
  pollingIntervalMs = 5000,
}: RepoConnectViewProps) {
  const canManage = currentUserRole === "owner" || currentUserRole === "maintainer";

  const [availableRepos, setAvailableRepos] = useState<AvailableRepo[]>([]);
  const [activeRepos, setActiveRepos] = useState<Repo[]>([]);
  const [isLoadingAvailable, setIsLoadingAvailable] = useState<boolean>(true);
  const [isLoadingActive, setIsLoadingActive] = useState<boolean>(true);
  const [availableError, setAvailableError] = useState<string | null>(null);
  const [isAppNotConnected, setIsAppNotConnected] = useState<boolean>(
    !githubInstallationId || githubInstallationId.trim().length === 0
  );

  const [searchQuery, setSearchQuery] = useState<string>("");
  const [activatingRepoId, setActivatingRepoId] = useState<number | string | null>(null);
  const [deactivatingRepo, setDeactivatingRepo] = useState<Repo | null>(null);
  const [isDeactivating, setIsDeactivating] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date>(new Date());

  // 1. Fetch Active Repositories
  const fetchActiveRepos = useCallback(
    async (isSilent = false) => {
      if (!isSilent) setIsLoadingActive(true);
      try {
        const res = await fetch(`/api/orgs/${orgId}/repos`, {
          method: "GET",
          headers: { "Content-Type": "application/json" },
        });

        if (res.ok) {
          const data: Repo[] = await res.json();
          setActiveRepos(data);
          setLastSyncedAt(new Date());
        }
      } catch (err) {
        console.error("Failed to fetch active repositories:", err);
      } finally {
        if (!isSilent) setIsLoadingActive(false);
      }
    },
    [orgId]
  );

  // 2. Fetch Available Repositories
  const fetchAvailableRepos = useCallback(
    async (isSilent = false) => {
      if (!isSilent) setIsLoadingAvailable(true);
      setAvailableError(null);

      // If installation ID is definitively not present, bypass API call
      if (!githubInstallationId || githubInstallationId.trim().length === 0) {
        setIsAppNotConnected(true);
        setIsLoadingAvailable(false);
        return;
      }

      // If user lacks maintainer role, available repos API returns 403, so skip fetching available list
      if (!canManage) {
        setIsLoadingAvailable(false);
        return;
      }

      try {
        const res = await fetch(`/api/orgs/${orgId}/repos/available`, {
          method: "GET",
          headers: { "Content-Type": "application/json" },
        });

        if (res.status === 400) {
          const body = await res.json().catch(() => ({}));
          if (body.error && String(body.error).toLowerCase().includes("github app not connected")) {
            setIsAppNotConnected(true);
            setAvailableRepos([]);
            return;
          }
        }

        if (res.ok) {
          const data: AvailableRepo[] = await res.json();
          setAvailableRepos(data);
          setIsAppNotConnected(false);
        } else {
          const errorData = await res.json().catch(() => ({}));
          setAvailableError(
            errorData.error || "Failed to load available repositories from GitHub."
          );
        }
      } catch (err: unknown) {
        const message = err instanceof Error ? err.message : "Network error fetching repositories";
        setAvailableError(message);
      } finally {
        if (!isSilent) setIsLoadingAvailable(false);
      }
    },
    [orgId, githubInstallationId, canManage]
  );

  // Initial Load
  useEffect(() => {
    fetchActiveRepos(false);
    fetchAvailableRepos(false);
  }, [fetchActiveRepos, fetchAvailableRepos]);

  // Polling for Active Repositories
  useEffect(() => {
    const interval = setInterval(() => {
      fetchActiveRepos(true);
    }, pollingIntervalMs);

    return () => clearInterval(interval);
  }, [fetchActiveRepos, pollingIntervalMs]);

  // 3. Activation Action Handler
  const handleActivateRepo = async (repo: AvailableRepo) => {
    if (!canManage) return;

    try {
      setActivatingRepoId(repo.github_repo_id);

      const res = await fetch(`/api/orgs/${orgId}/repos`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          github_repo_id: repo.github_repo_id,
          full_name: repo.full_name,
          default_branch: repo.default_branch,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        toastManager.add({
          title: "Activation Failed",
          description: data.error || "Could not activate repository.",
          type: "error",
        });
        return;
      }

      // Optimistically update local activeRepos list with pending status
      const activatedRecord: Repo = data;
      setActiveRepos((prev) => {
        const withoutCurrent = prev.filter(
          (r) => String(r.githubRepoId) !== String(repo.github_repo_id)
        );
        return [activatedRecord, ...withoutCurrent];
      });

      toastManager.add({
        title: "Repository Activated",
        description: `${repo.full_name} is now queued for indexing.`,
        type: "success",
      });

      // Refetch active list in background to sync server state
      fetchActiveRepos(true);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "An unexpected error occurred.";
      toastManager.add({
        title: "Activation Failed",
        description: message,
        type: "error",
      });
    } finally {
      setActivatingRepoId(null);
    }
  };

  // 4. Deactivation Action Handler
  const handleDeactivateRepo = async () => {
    if (!deactivatingRepo || !canManage) return;

    try {
      setIsDeactivating(true);

      const res = await fetch(`/api/orgs/${orgId}/repos/${deactivatingRepo.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
      });

      const data = await res.json();

      if (!res.ok) {
        toastManager.add({
          title: "Disconnection Failed",
          description: data.error || "Could not disconnect repository.",
          type: "error",
        });
        return;
      }

      // Remove from active state so it reappears in available list
      setActiveRepos((prev) => prev.filter((r) => r.id !== deactivatingRepo.id));

      toastManager.add({
        title: "Repository Disconnected",
        description: `${deactivatingRepo.fullName} was deactivated successfully.`,
        type: "success",
      });

      setDeactivatingRepo(null);
      // Refetch active list
      fetchActiveRepos(true);
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : "An unexpected error occurred.";
      toastManager.add({
        title: "Disconnection Failed",
        description: message,
        type: "error",
      });
    } finally {
      setIsDeactivating(false);
    }
  };

  // Calculate unactivated available repositories
  const activeRepoIdSet = new Set(activeRepos.map((r) => String(r.githubRepoId)));
  const activeFullNameSet = new Set(activeRepos.map((r) => r.fullName.toLowerCase()));

  const unactivatedAvailableRepos = availableRepos.filter(
    (repo) =>
      !activeRepoIdSet.has(String(repo.github_repo_id)) &&
      !activeFullNameSet.has(repo.full_name.toLowerCase())
  );

  const filteredAvailableRepos = unactivatedAvailableRepos.filter((repo) => {
    if (!searchQuery.trim()) return true;
    return repo.full_name.toLowerCase().includes(searchQuery.toLowerCase().trim());
  });

  return (
    <div className="min-h-screen bg-background p-4 sm:p-8" data-testid="repo-connect-container">
      <div className="mx-auto max-w-5xl space-y-6">
        {/* Page Breadcrumbs & Header */}
        <div className="flex flex-col gap-2 border-b border-border/60 pb-5">
          <div className="flex flex-wrap items-center gap-2.5 text-muted-foreground text-sm">
            <span className="flex items-center gap-1.5 hover:text-foreground transition-colors">
              <Building2 className="size-4" />
              <span>{orgName}</span>
            </span>
            <span>/</span>
            <span className="flex items-center gap-1.5 hover:text-foreground transition-colors">
              <GitFork className="size-4" />
              <span>Repositories</span>
            </span>
            <span>/</span>
            <span className="flex items-center gap-1.5 font-medium text-foreground">
              <span>Connect & Ingest</span>
            </span>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between pt-1">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-foreground flex items-center gap-2.5">
                <span>Repository Hub</span>
                <Badge variant="secondary" className="font-mono text-xs font-normal">
                  {orgSlug}
                </Badge>
              </h1>
              <p className="text-muted-foreground text-sm">
                Activate repositories for autonomous indexing, triage, and multi-agent workflows.
              </p>
            </div>

            {/* Live Telemetry Pill */}
            <div className="flex items-center gap-2.5 self-start sm:self-auto">
              <div className="flex items-center gap-1.5 rounded-full border border-border/70 bg-card px-3 py-1 text-xs text-muted-foreground shadow-xs">
                <Radio className="size-3 text-emerald-500 animate-pulse" />
                <span className="font-medium text-foreground">Live Telemetry</span>
                <span className="text-muted-foreground/60">·</span>
                <span className="font-mono">{lastSyncedAt.toLocaleTimeString()}</span>
              </div>
              <Button
                variant="outline"
                size="icon-sm"
                onClick={() => {
                  fetchActiveRepos(false);
                  fetchAvailableRepos(false);
                }}
                disabled={isLoadingActive || isLoadingAvailable}
                title="Refresh repositories"
              >
                <RefreshCw
                  className={`size-3.5 ${isLoadingActive || isLoadingAvailable ? "animate-spin" : ""}`}
                />
              </Button>
            </div>
          </div>
        </div>

        {/* Graceful Degradation: GitHub App Not Connected State */}
        {isAppNotConnected ? (
          <Card
            className="border-dashed border-border/80 bg-muted/20 text-center py-10"
            data-testid="unconnected-state-card"
          >
            <CardContent className="flex flex-col items-center justify-center space-y-4 max-w-md mx-auto">
              <div className="flex size-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <GitHubIcon className="size-6 text-foreground" />
              </div>
              <div className="space-y-1.5">
                <h3 className="text-lg font-semibold tracking-tight text-foreground">
                  GitHub App Not Connected
                </h3>
                <p className="text-sm text-muted-foreground">
                  Your organization does not have an active GitHub App installation. Connect GitHub
                  to grant DevOrbit repository access for code analysis and automated PR workflows.
                </p>
              </div>
              <div className="pt-2">
                {canManage ? (
                  <Link
                    href={`/dashboard/${orgSlug}/settings`}
                    className={buttonVariants({ variant: "default" })}
                    data-testid="connect-github-cta"
                  >
                    <GitHubIcon className="size-4 mr-2" />
                    Configure in Organization Settings
                    <ArrowUpRight className="size-3.5 ml-1.5 opacity-80" />
                  </Link>
                ) : (
                  <p className="text-xs text-muted-foreground italic">
                    Contact an organization owner or maintainer to connect GitHub.
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
        ) : null}

        {/* SECTION 1: Active Repositories */}
        <Card className="border-border/80 shadow-sm" data-testid="active-repos-card">
          <CardHeader className="pb-4">
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-center gap-2">
                <GitBranch className="size-5 text-primary" />
                <CardTitle className="text-lg font-semibold">Active Repositories</CardTitle>
                <Badge variant="outline" className="font-mono text-xs font-semibold ml-1">
                  {activeRepos.length}
                </Badge>
              </div>
              <p className="text-xs text-muted-foreground">
                Polling every {Math.round(pollingIntervalMs / 1000)}s for live ingestion updates
              </p>
            </div>
            <CardDescription>
              Repositories activated in DevOrbit. Once indexing completes and status reaches Ready,
              click the repository to open its workspace.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {isLoadingActive && activeRepos.length === 0 ? (
              <div className="flex items-center justify-center py-8 text-muted-foreground gap-2">
                <Spinner className="size-4 text-primary" />
                <span className="text-sm">Loading active repositories...</span>
              </div>
            ) : activeRepos.length === 0 ? (
              <div
                className="rounded-lg border border-dashed border-border/70 p-6 text-center text-sm text-muted-foreground bg-muted/10"
                data-testid="empty-active-repos"
              >
                No repositories activated yet. Choose from the available repositories below to begin
                ingestion.
              </div>
            ) : (
              <div className="rounded-lg border border-border/70 overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40">
                      <TableHead className="w-[45%] font-medium">Repository</TableHead>
                      <TableHead className="w-[20%] font-medium">Default Branch</TableHead>
                      <TableHead className="w-[20%] font-medium">Ingestion Status</TableHead>
                      <TableHead className="w-[15%] text-right font-medium">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {activeRepos.map((repo) => {
                      const repoSlug = repo.fullName.split("/")[1] || repo.fullName;
                      const isReady = repo.ingestionStatus === "ready";

                      return (
                        <TableRow key={repo.id} data-testid={`active-repo-row-${repo.id}`}>
                          <TableCell>
                            <div className="flex items-center gap-2.5">
                              <GitHubIcon className="size-4 text-muted-foreground shrink-0" />
                              {isReady ? (
                                <Link
                                  href={`/dashboard/${orgSlug}/repos/${repoSlug}`}
                                  className="font-medium text-foreground hover:text-primary hover:underline flex items-center gap-1 transition-colors"
                                  data-testid={`repo-link-${repo.id}`}
                                >
                                  <span>{repo.fullName}</span>
                                  <ExternalLink className="size-3 opacity-60 ml-0.5" />
                                </Link>
                              ) : (
                                <span className="font-medium text-foreground">{repo.fullName}</span>
                              )}
                            </div>
                          </TableCell>
                          <TableCell>
                            <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground">
                              <GitBranch className="size-3" />
                              {repo.defaultBranch}
                            </span>
                          </TableCell>
                          <TableCell>
                            <RepoStatusBadge status={repo.ingestionStatus} />
                          </TableCell>
                          <TableCell className="text-right">
                            {canManage ? (
                              <Button
                                variant="outline"
                                size="xs"
                                onClick={() => setDeactivatingRepo(repo)}
                                className="text-muted-foreground hover:text-destructive hover:border-destructive/40 transition-colors"
                                title="Disconnect repository"
                                data-testid={`disconnect-btn-${repo.id}`}
                              >
                                <Trash2 className="size-3 mr-1" />
                                Disconnect
                              </Button>
                            ) : (
                              <span className="text-xs text-muted-foreground/60 italic">
                                View only
                              </span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* SECTION 2: Available Repositories */}
        {!isAppNotConnected && (
          <Card className="border-border/80 shadow-sm" data-testid="available-repos-card">
            <CardHeader className="pb-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <GitHubIcon className="size-5 text-foreground" />
                    <CardTitle className="text-lg font-semibold">Available Repositories</CardTitle>
                    <Badge variant="secondary" className="font-mono text-xs font-medium ml-1">
                      {filteredAvailableRepos.length}
                    </Badge>
                  </div>
                  <CardDescription>
                    All repositories accessible through your GitHub App installation ready for
                    activation.
                  </CardDescription>
                </div>

                {/* Client-side search input */}
                <div className="relative w-full sm:w-64">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
                  <Input
                    placeholder="Search available repos..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    className="pl-8 text-xs h-8"
                    data-testid="repo-search-input"
                  />
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {!canManage ? (
                <div className="rounded-lg border border-border/70 bg-muted/20 p-4 text-xs text-muted-foreground">
                  You have viewer/contributor access. Only organization Maintainers and Owners can
                  activate new repositories.
                </div>
              ) : availableError ? (
                <div className="rounded-lg border border-destructive/30 bg-destructive/10 p-4 text-sm text-destructive flex items-center justify-between">
                  <span>{availableError}</span>
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => fetchAvailableRepos(false)}
                    className="border-destructive/30"
                  >
                    Retry
                  </Button>
                </div>
              ) : isLoadingAvailable ? (
                <div className="flex items-center justify-center py-8 text-muted-foreground gap-2">
                  <Spinner className="size-4 text-primary" />
                  <span className="text-sm">Fetching accessible repositories from GitHub...</span>
                </div>
              ) : unactivatedAvailableRepos.length === 0 ? (
                <div
                  className="rounded-lg border border-dashed border-border/70 p-6 text-center text-sm text-muted-foreground bg-muted/10"
                  data-testid="all-activated-notice"
                >
                  All accessible repositories from your GitHub App installation have been activated.
                </div>
              ) : filteredAvailableRepos.length === 0 ? (
                <div
                  className="rounded-lg border border-dashed border-border/70 p-6 text-center text-sm text-muted-foreground bg-muted/10"
                  data-testid="no-search-results-notice"
                >
                  No available repositories match &quot;{searchQuery}&quot;.
                </div>
              ) : (
                <div className="rounded-lg border border-border/70 overflow-hidden">
                  <Table>
                    <TableHeader>
                      <TableRow className="bg-muted/40">
                        <TableHead className="w-[55%] font-medium">Repository</TableHead>
                        <TableHead className="w-[25%] font-medium">Default Branch</TableHead>
                        <TableHead className="w-[20%] text-right font-medium">Action</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredAvailableRepos.map((repo) => {
                        const isActivating = activatingRepoId === repo.github_repo_id;

                        return (
                          <TableRow
                            key={String(repo.github_repo_id)}
                            data-testid={`available-repo-row-${repo.github_repo_id}`}
                          >
                            <TableCell>
                              <div className="flex items-center gap-2.5">
                                <GitFork className="size-4 text-muted-foreground shrink-0" />
                                <span className="font-medium text-foreground">
                                  {repo.full_name}
                                </span>
                              </div>
                            </TableCell>
                            <TableCell>
                              <span className="inline-flex items-center gap-1 rounded bg-muted px-2 py-0.5 font-mono text-xs text-muted-foreground">
                                <GitBranch className="size-3" />
                                {repo.default_branch}
                              </span>
                            </TableCell>
                            <TableCell className="text-right">
                              <Button
                                size="xs"
                                variant="default"
                                disabled={isActivating || !canManage}
                                loading={isActivating}
                                onClick={() => handleActivateRepo(repo)}
                                data-testid={`activate-btn-${repo.github_repo_id}`}
                                className="font-medium"
                              >
                                <Plus className="size-3 mr-1" />
                                Activate
                              </Button>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* Deactivation Confirmation Dialog */}
        {deactivatingRepo && (
          <AlertDialog
            open={Boolean(deactivatingRepo)}
            onOpenChange={(open) => !open && setDeactivatingRepo(null)}
          >
            <AlertDialogPortal>
              <AlertDialogBackdrop />
              <AlertDialogViewport>
                <AlertDialogPopup className="max-w-md" data-testid="deactivate-dialog">
                  <AlertDialogHeader>
                    <AlertDialogTitle className="flex items-center gap-2 text-destructive">
                      <ShieldAlert className="size-5" />
                      Disconnect Repository
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                      Are you sure you want to disconnect{" "}
                      <strong className="text-foreground">{deactivatingRepo.fullName}</strong>?
                      <span className="block mt-2">
                        This will pause active ingestion pipelines, revoke autonomous AI workflow
                        triggers, and soft-delete the repository record in DevOrbit.
                      </span>
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter className="gap-2 sm:gap-0">
                    <AlertDialogClose
                      render={
                        <Button
                          variant="outline"
                          disabled={isDeactivating}
                          onClick={() => setDeactivatingRepo(null)}
                        />
                      }
                    >
                      Cancel
                    </AlertDialogClose>
                    <Button
                      variant="destructive"
                      loading={isDeactivating}
                      disabled={isDeactivating}
                      onClick={handleDeactivateRepo}
                      className="font-medium"
                      data-testid="confirm-deactivate-btn"
                    >
                      Disconnect Repository
                    </Button>
                  </AlertDialogFooter>
                </AlertDialogPopup>
              </AlertDialogViewport>
            </AlertDialogPortal>
          </AlertDialog>
        )}
      </div>
    </div>
  );
}
