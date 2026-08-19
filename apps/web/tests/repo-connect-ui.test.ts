import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { RepoStatusBadge } from "../src/components/repos/repo-status-badge";
import { RepoConnectView } from "../src/components/repos/repo-connect-view";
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

      expect(html).toContain("GitHub App Not Connected");
      expect(html).toContain("/dashboard/acme-corp/settings");
      expect(html).toContain("Configure in Organization Settings");
    });

    it("renders active repos section and telemetry headers when connected", () => {
      const html = renderToString(React.createElement(RepoConnectView, defaultProps));

      expect(html).toContain("Repository Hub");
      expect(html).toContain("acme-corp");
      expect(html).toContain("Live Telemetry");
      expect(html).toContain("Active Repositories");
      expect(html).toContain("Available Repositories");
    });

    it("renders search input in available repositories section for maintainers", () => {
      const html = renderToString(React.createElement(RepoConnectView, defaultProps));

      expect(html).toContain("Search available repos...");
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
  });
});
