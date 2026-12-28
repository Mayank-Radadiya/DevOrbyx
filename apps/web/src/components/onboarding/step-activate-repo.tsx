"use client";

import React, { useState, useMemo, useRef, useEffect } from "react";
import {
  FolderGit2,
  GitBranch,
  Search,
  CheckCircle2,
  Loader2,
  RefreshCw,
  ArrowRight,
  ArrowLeft,
  ExternalLink,
  ShieldAlert,
  AlertCircle,
  Check,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { RepoStatusBadge } from "@/components/repos/repo-status-badge";
import { useOnboarding } from "./onboarding-context";
import { cn } from "@/lib/utils";
import { githubInstallStartPath } from "@/lib/github/install-url";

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

/** Lets organization members select repositories during onboarding. */
export function StepActivateRepo() {
  const {
    org,
    currentUserRole,
    availableRepos,
    activeRepos,
    isLoadingAvailable,
    isLoadingActive,
    isAppNotConnected,
    availableError,
    activatingRepoId,
    activateRepo,
    nextStep,
    prevStep,
    skipOnboarding,
    isCompleting,
    refreshRepos,
    githubAppSlug,
  } = useOnboarding();

  const [searchQuery, setSearchQuery] = useState("");
  const searchInputRef = useRef<HTMLInputElement>(null);
  const canManage = currentUserRole === "owner" || currentUserRole === "maintainer";

  // Keyboard shortcut: "/" to focus search
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA")) return;
      if (e.key === "/" || ((e.metaKey || e.ctrlKey) && e.key === "k")) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const activeRepoIdSet = useMemo(
    () => new Set(activeRepos.map((r) => String(r.githubRepoId))),
    [activeRepos]
  );
  const activeFullNameSet = useMemo(
    () => new Set(activeRepos.map((r) => r.fullName.toLowerCase())),
    [activeRepos]
  );

  const unactivatedAvailableRepos = useMemo(
    () =>
      availableRepos.filter(
        (repo) =>
          !activeRepoIdSet.has(String(repo.github_repo_id)) &&
          !activeFullNameSet.has(repo.full_name.toLowerCase())
      ),
    [availableRepos, activeRepoIdSet, activeFullNameSet]
  );

  const filteredAvailable = useMemo(() => {
    if (!searchQuery.trim()) return unactivatedAvailableRepos;
    const q = searchQuery.toLowerCase().trim();
    return unactivatedAvailableRepos.filter(
      (r) =>
        r.full_name.toLowerCase().includes(q) || (r.default_branch || "").toLowerCase().includes(q)
    );
  }, [unactivatedAvailableRepos, searchQuery]);

  const filteredActive = useMemo(() => {
    if (!searchQuery.trim()) return activeRepos;
    const q = searchQuery.toLowerCase().trim();
    return activeRepos.filter(
      (r) =>
        r.fullName.toLowerCase().includes(q) || (r.defaultBranch || "").toLowerCase().includes(q)
    );
  }, [activeRepos, searchQuery]);

  const connectedInstallationId = !isAppNotConnected && org.githubInstallationId;
  const canConnectGitHub = Boolean(connectedInstallationId) || currentUserRole === "owner";
  let connectGitHubUrl = `/dashboard/${org.slug}/settings`;
  if (connectedInstallationId) {
    connectGitHubUrl = `https://github.com/settings/installations/${connectedInstallationId}`;
  } else if (githubAppSlug && canConnectGitHub) {
    connectGitHubUrl = githubInstallStartPath(org.id);
  }

  const hasActiveRepos = activeRepos.length > 0;

  return (
    <div className="space-y-6" data-testid="onboarding-step-2">
      {/* Header card */}
      <div className="relative overflow-hidden rounded-3xl border border-zinc-200/80 bg-white/90 p-6 sm:p-8 shadow-[0_20px_50px_-15px_rgba(0,0,0,0.06)] backdrop-blur-2xl dark:border-white/10 dark:bg-[#0a0b10]/95 dark:shadow-[0_24px_80px_-15px_rgba(0,0,0,0.9)]">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h2 className="text-xl sm:text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                Activate Your Repository
              </h2>
              {hasActiveRepos && (
                <Badge
                  variant="outline"
                  className="gap-1 border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono text-[10px]"
                >
                  <CheckCircle2 className="size-3" />
                  <span>{activeRepos.length} Connected</span>
                </Badge>
              )}
            </div>
            <p className="text-xs sm:text-sm text-zinc-500 dark:text-zinc-400">
              Select one or more repositories for AST indexing, automated PR reviews, and AI
              assistance.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => refreshRepos()}
              disabled={isLoadingActive || isLoadingAvailable}
              className="gap-1.5 text-xs font-mono"
            >
              <RefreshCw
                className={cn(
                  "size-3.5",
                  (isLoadingActive || isLoadingAvailable) && "animate-spin text-blue-500"
                )}
              />
              <span>Refresh</span>
            </Button>

            {canConnectGitHub && (
              <a
                href={connectGitHubUrl}
                target={githubAppSlug ? "_blank" : "_self"}
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-100 px-3 py-1.5 text-xs font-semibold text-zinc-800 transition-colors hover:bg-zinc-200 dark:border-white/10 dark:bg-white/5 dark:text-zinc-200 dark:hover:bg-white/10"
              >
                <GitHubIcon className="size-3.5" />
                <span>Configure GitHub App</span>
                <ExternalLink className="size-3 opacity-60" />
              </a>
            )}
          </div>
        </div>

        {/* Search Bar */}
        <div className="mt-6">
          <div className="relative">
            <Search className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-zinc-400" />
            <Input
              ref={searchInputRef}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter repositories by name or branch... (Press '/' to focus)"
              className="pl-10 pr-12 text-xs sm:text-sm h-10 rounded-xl bg-zinc-50/80 dark:bg-white/4 border-zinc-200 dark:border-white/10"
              data-testid="onboarding-repo-search-input"
            />
            <kbd className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rounded border border-zinc-200 bg-zinc-100 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 dark:border-white/10 dark:bg-white/5 dark:text-zinc-500">
              /
            </kbd>
          </div>
        </div>

        {/* GitHub Not Connected or Error State */}
        {isAppNotConnected ? (
          <div
            className="mt-6 rounded-2xl border border-amber-500/30 bg-amber-500/5 p-6 text-center space-y-3 dark:bg-amber-500/10"
            data-testid="github-not-connected-banner"
          >
            <div className="mx-auto flex size-12 items-center justify-center rounded-2xl border border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400">
              <ShieldAlert className="size-6" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                GitHub App Not Connected
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Connect your organization to the DevOrbit GitHub App to grant read access to your
                repositories for AST indexing and PR reviews.
              </p>
            </div>
            {canConnectGitHub ? (
              <a
                href={connectGitHubUrl}
                target={githubAppSlug ? "_blank" : "_self"}
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
                data-testid="reconnect-github-btn"
              >
                <GitHubIcon className="size-4" />
                <span>Connect GitHub App</span>
                <ExternalLink className="size-3" />
              </a>
            ) : (
              <p className="text-xs text-muted-foreground">
                Contact an org owner to connect GitHub.
              </p>
            )}
          </div>
        ) : availableError ? (
          <div
            className="mt-6 rounded-2xl border border-rose-500/30 bg-rose-500/5 p-6 text-center space-y-3 dark:bg-rose-500/10"
            data-testid="github-error-banner"
          >
            <div className="mx-auto flex size-12 items-center justify-center rounded-2xl border border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400">
              <AlertCircle className="size-6" />
            </div>
            <div className="space-y-1 max-w-md mx-auto">
              <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                Repository Access Error
              </h3>
              <p className="text-xs text-rose-600 dark:text-rose-400">{availableError}</p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                If the GitHub installation token has expired or permissions changed, reconnect the
                GitHub App.
              </p>
            </div>
            {canConnectGitHub ? (
              <a
                href={connectGitHubUrl}
                target={githubAppSlug ? "_blank" : "_self"}
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 rounded-xl bg-zinc-900 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
                data-testid="reconnect-github-app-error-btn"
              >
                <RefreshCw className="size-3.5" />
                <span>
                  {connectedInstallationId ? "Configure GitHub App" : "Reconnect GitHub App"}
                </span>
              </a>
            ) : (
              <p className="text-xs text-muted-foreground">
                Contact an org owner to connect GitHub.
              </p>
            )}
          </div>
        ) : null}

        {/* Repository Lists */}
        <div className="mt-6 space-y-6">
          {/* Active Repositories Section */}
          {filteredActive.length > 0 && (
            <div className="space-y-3" data-testid="active-repos-section">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-mono">
                  Active Repositories ({filteredActive.length})
                </span>
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono">
                  Ready for AI interaction
                </span>
              </div>

              <div className="grid grid-cols-1 gap-2.5">
                {filteredActive.map((repo) => (
                  <div
                    key={repo.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4 transition-all duration-150 hover:border-emerald-500/50 dark:bg-emerald-500/8"
                    data-testid={`active-repo-card-${repo.id}`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-emerald-500/40 bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
                        <Check className="size-4 stroke-[3]" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-semibold text-sm text-zinc-900 dark:text-zinc-100 truncate">
                            {repo.fullName}
                          </span>
                          <Badge
                            variant="outline"
                            className="font-mono text-[10px] gap-1 px-2 py-0.5"
                          >
                            <GitBranch className="size-2.5" />
                            <span>{repo.defaultBranch}</span>
                          </Badge>
                        </div>
                        <span className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">
                          ID: {repo.githubRepoId}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0 self-end sm:self-center">
                      <RepoStatusBadge status={repo.ingestionStatus} />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Available to Activate Section */}
          {!isAppNotConnected && !availableError && (
            <div className="space-y-3" data-testid="available-repos-section">
              <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400 font-mono">
                Available Repositories ({filteredAvailable.length})
              </span>

              {isLoadingAvailable ? (
                <div className="flex flex-col items-center justify-center p-8 text-center space-y-2 border border-dashed rounded-2xl border-zinc-200 dark:border-white/10">
                  <Loader2 className="size-6 animate-spin text-blue-500" />
                  <p className="text-xs text-zinc-500">
                    Loading accessible repositories from GitHub...
                  </p>
                </div>
              ) : filteredAvailable.length === 0 ? (
                <div className="p-6 text-center border border-dashed rounded-2xl border-zinc-200 dark:border-white/10">
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {searchQuery
                      ? "No repositories match your search filter."
                      : "All accessible repositories are already activated."}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2.5 max-h-96 overflow-y-auto pr-1">
                  {filteredAvailable.map((repo) => {
                    const isActivating = activatingRepoId === repo.github_repo_id;
                    return (
                      <div
                        key={repo.github_repo_id}
                        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-zinc-200/80 bg-zinc-50/70 p-4 transition-all duration-150 hover:border-zinc-300 hover:bg-white dark:border-white/8 dark:bg-white/3 dark:hover:border-white/15 dark:hover:bg-white/6"
                        data-testid={`available-repo-card-${repo.github_repo_id}`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-zinc-200/80 bg-white text-zinc-700 shadow-xs dark:border-white/10 dark:bg-white/5 dark:text-zinc-300">
                            <FolderGit2 className="size-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className="font-semibold text-sm text-zinc-900 dark:text-zinc-100 truncate">
                                {repo.full_name}
                              </span>
                              <Badge
                                variant="outline"
                                className="font-mono text-[10px] gap-1 px-2 py-0.5"
                              >
                                <GitBranch className="size-2.5" />
                                <span>{repo.default_branch || "main"}</span>
                              </Badge>
                            </div>
                            <span className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono">
                              ID: {repo.github_repo_id}
                            </span>
                          </div>
                        </div>

                        <div className="shrink-0 self-end sm:self-center">
                          <Button
                            size="sm"
                            onClick={() => activateRepo(repo)}
                            disabled={!canManage || isActivating}
                            className="gap-1.5 text-xs font-semibold h-8 rounded-lg bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
                            data-testid={`activate-repo-btn-${repo.github_repo_id}`}
                          >
                            {isActivating ? (
                              <>
                                <Loader2 className="size-3.5 animate-spin" />
                                <span>Activating...</span>
                              </>
                            ) : (
                              <>
                                <Plus className="size-3.5" />
                                <span>Activate</span>
                              </>
                            )}
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Action Footer */}
        <div className="mt-8 flex flex-col sm:flex-row items-center justify-between gap-4 pt-6 border-t border-zinc-200/60 dark:border-white/8">
          <div className="flex items-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={prevStep}
              className="gap-1.5 text-xs"
              data-testid="onboarding-back-btn"
            >
              <ArrowLeft className="size-3.5" />
              <span>Back</span>
            </Button>
            <button
              type="button"
              onClick={skipOnboarding}
              disabled={isCompleting}
              className="text-xs font-medium text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-100 transition-colors"
              data-testid="skip-onboarding-step2-btn"
            >
              Skip Onboarding
            </button>
          </div>

          <Button
            size="lg"
            onClick={nextStep}
            className="w-full sm:w-auto gap-2 bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white font-semibold text-xs h-11 px-6 shadow-md transition-all active:scale-[0.98]"
            data-testid="continue-to-step3-btn"
          >
            <span>{hasActiveRepos ? "Continue to AI Interaction" : "Next Step"}</span>
            <ArrowRight className="size-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}
