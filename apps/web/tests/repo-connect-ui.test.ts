import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { RepoStatusBadge } from "../src/components/repos/repo-status-badge";
import {
  RepoConnectView,
  ActiveReposTable,
  AvailableReposTable,
} from "../src/components/repos/repo-connect-view";
import { generateMetadata } from "../src/app/dashboard/[slug]/repos/connect/page";

describe("Task 48: Repository Connection & Activation UI Suite", () => {
  describe("RepoStatusBadge Unit Tests", () => {
    it("renders pending status with clock badge", () => {
      const html = renderToString(React.createElement(RepoStatusBadge, { status: "pending" }));
      expect(html).toContain("Pending");
      expect(html).toContain('data-testid="status-badge-pending"');
    });

    it("renders indexing status with animated spinner badge", () => {
      const html = renderToString(React.createElement(RepoStatusBadge, { status: "indexing" }));
      expect(html).toContain("Indexing");
      expect(html).toContain('data-testid="status-badge-indexing"');
    });

    it("renders ready status with emerald check badge", () => {
      const html = renderToString(React.createElement(RepoStatusBadge, { status: "ready" }));
      expect(html).toContain("Ready");
      expect(html).toContain('data-testid="status-badge-ready"');
    });

    it("renders error status with destructive alert badge", () => {
      const html = renderToString(React.createElement(RepoStatusBadge, { status: "error" }));
      expect(html).toContain("Error");
      expect(html).toContain('data-testid="status-badge-error"');
    });
  });

  describe("RepoConnectPage Server Component & Metadata", () => {
    it("generates correct dynamic metadata for organization slug", async () => {
      const metadata = await generateMetadata({
        params: Promise.resolve({ slug: "acme-corp" }),
      });
      expect(metadata.title).toBe("Connect Repositories | acme-corp | DevOrbit");
      expect(metadata.description).toContain("acme-corp");
    });
  });

  describe("RepoConnectView Component", () => {
    const defaultProps = {
      orgId: "org-1234-uuid",
      orgSlug: "acme-corp",
      orgName: "Acme Corporation",
      githubInstallationId: "gh-inst-9999",
      currentUserRole: "maintainer" as const,
    };

    it("renders unconnected state card when githubInstallationId is missing", () => {
      const html = renderToString(
        React.createElement(RepoConnectView, {
          ...defaultProps,
          githubInstallationId: null,
        })
      );

      expect(html).toContain("Connect GitHub Organization");
      expect(html).toContain('data-testid="unconnected-state-card"');
      expect(html).toContain("View required scopes");
      expect(html).toContain("Grant GitHub access");
      expect(html).toContain("Live");
      expect(html).toContain("Connect GitHub to get started");
    });

    it("renders active repos section and telemetry headers when connected", () => {
      const html = renderToString(React.createElement(RepoConnectView, defaultProps));

      expect(html).toContain("GitHub Connected");
      expect(html).toContain("acme-corp");
      expect(html).toContain("Live");
      expect(html).toContain("Active");
      expect(html).toContain("Available");
    });

    it("renders theme toggle button in navbar", () => {
      const html = renderToString(React.createElement(RepoConnectView, defaultProps));
      expect(html).toContain('data-testid="theme-toggle-button"');
    });

    it("renders search input in available repositories section for maintainers", () => {
      const html = renderToString(React.createElement(RepoConnectView, defaultProps));

      expect(html).toContain("repo-search-input");
      expect(html).toContain('data-testid="repo-search-input"');
    });

    it("renders viewer-restricted notice when user has viewer role", () => {
      const html = renderToString(
        React.createElement(RepoConnectView, {
          ...defaultProps,
          currentUserRole: "viewer",
        })
      );

      expect(html).toContain("You have viewer/contributor access");
      expect(html).toContain(
        "Only organization Maintainers and Owners can activate new repositories"
      );
    });

    it("renders contributor-restricted notice when user has contributor role", () => {
      const html = renderToString(
        React.createElement(RepoConnectView, {
          ...defaultProps,
          currentUserRole: "contributor",
        })
      );

      expect(html).toContain("You have viewer/contributor access");
      expect(html).toContain(
        "Only organization Maintainers and Owners can activate new repositories"
      );
    });

    it("renders custom GitHub App installation URL with state parameter when githubAppSlug is supplied", () => {
      const html = renderToString(
        React.createElement(RepoConnectView, {
          ...defaultProps,
          githubInstallationId: null,
          githubAppSlug: "devorbit-app",
        })
      );

      expect(html).toContain(
        "https://github.com/apps/devorbit-app/installations/new?state=org-1234-uuid"
      );
      expect(html).toContain("Connect GitHub");
    });

    it("renders onboarding 3-step checklist and telemetry panel in right column", () => {
      const html = renderToString(React.createElement(RepoConnectView, defaultProps));

      expect(html).toContain("Grant GitHub access");
      expect(html).toContain("Activate repositories");
      expect(html).toContain("Auto-index");
      expect(html).toContain("Live");
    });

    it("displays installation ID badge chip when connected", () => {
      const html = renderToString(React.createElement(RepoConnectView, defaultProps));
      expect(html).toContain("ID: gh-inst-9999");
    });
  });

  describe("ActiveReposTable Unit Tests", () => {
    const tableProps = {
      repos: [],
      isLoading: false,
      isConnected: true,
      canManage: true,
      orgSlug: "acme-corp",
      onDisconnect: () => {},
      searchQuery: "",
    };

    it("renders empty state guidance when connected and repos list is empty", () => {
      const html = renderToString(React.createElement(ActiveReposTable, tableProps));
      expect(html).toContain("No repositories activated");
      expect(html).toContain("Switch to the Available tab to activate your first repository");
      expect(html).toContain('data-testid="empty-active-repos"');
    });

    it("renders 'View Available Repositories' button when availableCount > 0", () => {
      const html = renderToString(
        React.createElement(ActiveReposTable, {
          ...tableProps,
          availableCount: 5,
          onSwitchToAvailable: () => {},
        })
      );
      expect(html).toContain("View Available Repositories (5)");
      expect(html).toContain('data-testid="switch-to-available-btn"');
    });

    it("renders loading state spinner when isLoading is true", () => {
      const html = renderToString(
        React.createElement(ActiveReposTable, {
          ...tableProps,
          isLoading: true,
        })
      );
      expect(html).toContain("Loading repositories…");
    });
  });

  describe("AvailableReposTable Unit Tests", () => {
    const availableProps = {
      repos: [],
      isLoading: false,
      canManage: true,
      availableError: null,
      unactivatedCount: 0,
      activatingRepoId: null,
      searchQuery: "",
      onActivate: () => {},
      onRetry: () => {},
    };

    it("renders 'No repositories found' notice when unactivatedCount is 0 and activeCount is 0", () => {
      const html = renderToString(
        React.createElement(AvailableReposTable, {
          ...availableProps,
          activeCount: 0,
          connectGitHubUrl: "https://github.com/apps/devorbyx/installations/new",
        })
      );
      expect(html).toContain("No repositories found");
      expect(html).toContain('data-testid="no-repos-found-notice"');
      expect(html).toContain("Configure in GitHub");
    });

    it("renders 'All repositories activated' notice when unactivatedCount is 0 and activeCount > 0", () => {
      const html = renderToString(
        React.createElement(AvailableReposTable, {
          ...availableProps,
          activeCount: 3,
        })
      );
      expect(html).toContain("All repositories activated");
      expect(html).toContain('data-testid="all-activated-notice"');
    });

    it("renders error banner and retry button when availableError is present", () => {
      const html = renderToString(
        React.createElement(AvailableReposTable, {
          ...availableProps,
          availableError: "GitHub API rate limit exceeded",
        })
      );
      expect(html).toContain("GitHub API rate limit exceeded");
      expect(html).toContain("Retry");
    });

    it("renders available repo rows with Activate button when repos are available", () => {
      const sampleRepo = {
        github_repo_id: 123456,
        full_name: "R-Mayank/webprodigies-yeezy",
        default_branch: "main",
        is_private: false,
      };
      const html = renderToString(
        React.createElement(AvailableReposTable, {
          ...availableProps,
          repos: [sampleRepo],
          unactivatedCount: 1,
        })
      );
      expect(html).toContain("R-Mayank/webprodigies-yeezy");
      expect(html).toContain("main");
      expect(html).toContain("Activate");
      expect(html).toContain('data-testid="activate-btn-123456"');
    });
  });
});
