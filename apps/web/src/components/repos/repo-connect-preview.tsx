"use client";

import { useState } from "react";
import type { Repo } from "@/db";
import { RepoConnectScreen, type RepoConnectViewProps } from "./repo-connect-view";

const noAction = () => {};
const noFetch = async () => {};

/** Renders deterministic connection states through the production screen's data boundary. */
export function RepoConnectPreview({
  state,
  repos,
  epoch,
  ...props
}: RepoConnectViewProps & { state: string; repos: Repo[]; epoch: string }) {
  const [activeTab, setActiveTab] = useState<"active" | "available">("active");
  const connected = state !== "empty";
  return (
    <RepoConnectScreen
      {...props}
      data={{
        currentInstallationId: connected ? (props.githubInstallationId ?? null) : null,
        isAppNotConnected: !connected,
        isConnecting: false,
        handleConnectClick: noAction,
        activeRepos: repos,
        availableRepos:
          connected && state !== "error"
            ? [
                {
                  github_repo_id: 2041,
                  full_name: "orchard-lab/docs",
                  default_branch: "main",
                },
              ]
            : [],
        isLoadingActive: state === "loading",
        isLoadingAvailable: false,
        activeError: state === "error",
        availableError: null,
        activeTab,
        setActiveTab,
        lastSyncedAt: new Date(epoch),
        refreshAll: noFetch,
        fetchActiveRepos: noFetch,
        fetchAvailableRepos: noFetch,
        activatingRepoId: null,
        handleActivateRepo: noFetch,
        deactivatingRepo: null,
        setDeactivatingRepo: noAction,
        isDeactivating: false,
        handleDeactivateRepo: noFetch,
      }}
    />
  );
}
