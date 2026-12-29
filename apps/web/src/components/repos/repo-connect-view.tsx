"use client";

import Link from "next/link";
import { RefreshCw } from "lucide-react";
import type { OrgRole } from "@/db";
import { ThemeToggle } from "@/components/motion/theme-toggle";
import { Button, buttonVariants } from "@/components/ui/button";
import { getInstallationAction } from "./repo-connect-installation";
import { RepoConnectInstallationPanel } from "./repo-connect-installation-panel";
import { RepoConnectWorkspace } from "./repo-connect-workspace";
import { RepoDeactivateDialog } from "./repo-deactivate-dialog";
import { useRepoConnect } from "./use-repo-connect";

export { ActiveReposTable, type ActiveReposTableProps } from "./active-repos-table";
export { AvailableReposTable, type AvailableReposTableProps } from "./available-repos-table";

export interface RepoConnectViewProps {
  orgId: string;
  orgSlug: string;
  orgName: string;
  githubInstallationId: string | null | undefined;
  currentUserRole: OrgRole;
  pollingIntervalMs?: number;
  githubAppSlug?: string;
}

/** Connects a GitHub App and manages the organization's repository inventory. */
export function RepoConnectView({
  orgId,
  orgSlug,
  orgName,
  githubInstallationId,
  currentUserRole,
  pollingIntervalMs = 5000,
  githubAppSlug = process.env.NEXT_PUBLIC_GITHUB_APP_SLUG,
}: RepoConnectViewProps) {
  const canManage = currentUserRole === "owner" || currentUserRole === "maintainer";
  const data = useRepoConnect({
    orgId,
    canManage,
    githubInstallationId,
    githubAppSlug,
    pollingIntervalMs,
  });
  return (
    <RepoConnectScreen
      orgId={orgId}
      orgSlug={orgSlug}
      orgName={orgName}
      githubInstallationId={githubInstallationId}
      currentUserRole={currentUserRole}
      pollingIntervalMs={pollingIntervalMs}
      githubAppSlug={githubAppSlug}
      data={data}
    />
  );
}

/** Renders installation and repository state with the existing connection controls. */
export function RepoConnectScreen({
  orgId,
  orgSlug,
  orgName,
  githubInstallationId,
  currentUserRole,
  pollingIntervalMs = 5000,
  githubAppSlug,
  data,
}: RepoConnectViewProps & { data: ReturnType<typeof useRepoConnect> }) {
  const canManage = currentUserRole === "owner" || currentUserRole === "maintainer";
  const {
    activeRepos,
    currentInstallationId,
    isAppNotConnected,
    isConnecting,
    handleConnectClick,
    lastSyncedAt,
    refreshAll,
    isLoadingActive,
    isLoadingAvailable,
    deactivatingRepo,
    setDeactivatingRepo,
    isDeactivating,
    handleDeactivateRepo,
  } = data;
  const installationId = currentInstallationId || githubInstallationId;
  const isConnected = !isAppNotConnected && Boolean(installationId);
  const { canConnectGitHub, connectGitHubUrl } = getInstallationAction({
    orgId,
    orgSlug,
    githubAppSlug,
    installationId,
    isConnected,
    userRole: currentUserRole,
  });
  const activeCount = activeRepos.length;
  const indexingCount = activeRepos.filter((r) => r.ingestionStatus === "indexing").length;
  const readyCount = activeRepos.filter((r) => r.ingestionStatus === "ready").length;

  return (
    <div
      className="mx-auto w-full min-w-0 max-w-6xl space-y-6 px-4 py-6 text-text md:px-6 xl:px-8 xl:py-8"
      data-testid="repo-connect-container"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-hairline pb-3">
        <nav aria-label="Breadcrumb" className="min-w-0 text-caption text-muted-foreground">
          <ol className="flex min-w-0 items-center gap-2">
            <li className="min-w-0">
              <Link
                href={`/dashboard/${orgSlug}`}
                className="block truncate rounded-sm underline-offset-4 hover:text-foreground hover:underline"
                title={orgName}
              >
                {orgName}
              </Link>
            </li>
            <li aria-hidden="true" className="shrink-0">
              /
            </li>
            <li className="shrink-0">
              <Link
                href={`/dashboard/${orgSlug}/repos`}
                className="underline-offset-4 hover:underline"
              >
                Repositories
              </Link>
            </li>
            <li aria-hidden="true" className="shrink-0">
              /
            </li>
            <li aria-current="page" className="shrink-0 font-medium text-foreground">
              Connect
            </li>
          </ol>
        </nav>

        <div className="flex flex-wrap items-center gap-2">
          <div
            className="flex items-center gap-2 text-caption text-muted-foreground tabular-nums"
            title={`Live telemetry active. Polling every ${Math.round(pollingIntervalMs / 1000)}s.`}
          >
            <span aria-hidden="true" className="size-2 rounded-full bg-success" />
            <span className="font-medium text-foreground">Live</span>
            <span aria-hidden="true">·</span>
            <time dateTime={lastSyncedAt.toISOString()} suppressHydrationWarning>
              {lastSyncedAt.toLocaleTimeString("en-GB", {
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
                timeZone: "UTC",
              })}{" "}
              UTC
            </time>
          </div>

          <Button
            variant="ghost"
            size="icon"
            className="min-h-(--target) min-w-(--target)"
            onClick={() => {
              void refreshAll(false);
            }}
            disabled={isLoadingActive || isLoadingAvailable}
            aria-label="Refresh telemetry"
            title="Refresh repository telemetry"
          >
            <RefreshCw
              aria-hidden="true"
              className={isLoadingActive || isLoadingAvailable ? "motion-safe:animate-spin" : ""}
            />
          </Button>

          <ThemeToggle
            className={buttonVariants({
              variant: "ghost",
              size: "icon",
              className: "min-h-(--target) min-w-(--target)",
            })}
            iconClassName="size-4"
            start="top-right"
            variant="circle-blur"
            data-testid="theme-toggle-button"
          />
        </div>
      </div>

      <RepoConnectInstallationPanel
        orgName={orgName}
        githubAppSlug={githubAppSlug}
        installationId={installationId}
        isAppNotConnected={isAppNotConnected}
        isConnected={isConnected}
        isConnecting={isConnecting}
        canManage={canManage}
        canConnectGitHub={canConnectGitHub}
        connectGitHubUrl={connectGitHubUrl}
        handleConnectClick={handleConnectClick}
        activeCount={activeCount}
        readyCount={readyCount}
        indexingCount={indexingCount}
      />

      <RepoConnectWorkspace
        data={data}
        canManage={canManage}
        connectGitHubUrl={connectGitHubUrl}
        indexingCount={indexingCount}
        isConnected={isConnected}
        orgSlug={orgSlug}
        pollingIntervalMs={pollingIntervalMs}
        readyCount={readyCount}
      />

      {deactivatingRepo && (
        <RepoDeactivateDialog
          deactivatingRepo={deactivatingRepo}
          isDeactivating={isDeactivating}
          onDismiss={() => setDeactivatingRepo(null)}
          handleDeactivateRepo={handleDeactivateRepo}
        />
      )}
    </div>
  );
}
