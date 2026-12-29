import { describe, expect, it } from "bun:test";
import {
  getUnactivatedRepos,
  searchActiveRepos,
  searchAvailableRepos,
} from "@/components/repos/repo-connect-filters";
import {
  getInstallationAction,
  getInstallationPipeline,
  isInstallationUnavailable,
  normalizeInstallationId,
} from "@/components/repos/repo-connect-installation";

const active = [
  { githubRepoId: "1", fullName: "acme/renamed", defaultBranch: "develop" },
  { githubRepoId: "2", fullName: "acme/duplicate", defaultBranch: "main" },
];

const available = [
  { github_repo_id: 1, full_name: "acme/old-name", default_branch: "main" },
  { github_repo_id: "3", full_name: "Acme/Duplicate", default_branch: "main" },
  { github_repo_id: 4, full_name: "acme/new", default_branch: "develop" },
];

describe("repository connection filters", () => {
  it("dedupes by normalized GitHub ID or case-insensitive full name", () => {
    expect(getUnactivatedRepos(available, active)).toEqual([available[2]]);
  });

  it("matches names and default branches across both tabs", () => {
    expect(searchActiveRepos(active, "  DEVelop  ")).toEqual([active[0]]);
    expect(searchActiveRepos(active, "  DUPLICATE  ")).toEqual([active[1]]);
    expect(searchAvailableRepos(available, "  DEVelop  ")).toEqual([available[2]]);
    expect(searchAvailableRepos(available, "  OLD-NAME  ")).toEqual([available[0]]);
  });

  it("preserves the original list for blank searches", () => {
    expect(searchActiveRepos(active, "  ")).toBe(active);
    expect(searchAvailableRepos(available, "")).toBe(available);
  });
});

describe("GitHub installation", () => {
  const organization = { orgId: "acme-org", orgSlug: "acme", githubAppSlug: "app" };

  it("normalizes IDs and recognizes revoked or missing installations", () => {
    expect(normalizeInstallationId(" 42 ")).toBe("42");
    expect(normalizeInstallationId("   ")).toBeNull();
    expect(isInstallationUnavailable("Installation was REVOKED")).toBe(true);
    expect(isInstallationUnavailable("GitHub rate limit exceeded")).toBe(false);
  });

  it("allows owners to connect and maintainers to configure existing installations", () => {
    const disconnected = { ...organization, installationId: null, isConnected: false };
    expect(getInstallationAction({ ...disconnected, userRole: "owner" })).toEqual({
      canConnectGitHub: true,
      connectGitHubUrl: "/api/github/install-state?orgId=acme-org",
    });
    expect(
      getInstallationAction({ ...disconnected, userRole: "maintainer" }).canConnectGitHub
    ).toBe(false);
    const connected = { ...organization, installationId: "42", isConnected: true };
    expect(getInstallationAction({ ...connected, userRole: "maintainer" })).toEqual({
      canConnectGitHub: true,
      connectGitHubUrl: "https://github.com/settings/installations/42",
    });
    expect(getInstallationAction({ ...connected, userRole: "contributor" }).canConnectGitHub).toBe(
      false
    );
  });

  it("advances the pipeline from connection through indexing to ready", () => {
    const empty = { activeCount: 0, indexingCount: 0, readyCount: 0 };
    expect(getInstallationPipeline(false, empty).map((step) => step.state)).toEqual([
      "active",
      "pending",
      "pending",
    ]);
    expect(getInstallationPipeline(true, empty).map((step) => step.state)).toEqual([
      "done",
      "active",
      "pending",
    ]);
    expect(
      getInstallationPipeline(true, { ...empty, activeCount: 2, indexingCount: 2 })[2]
    ).toEqual({ state: "active", sublabel: "2 indexing…" });
    expect(
      getInstallationPipeline(true, { activeCount: 2, indexingCount: 1, readyCount: 1 })[2]
    ).toEqual({ state: "done", sublabel: "1 ready" });
  });
});
