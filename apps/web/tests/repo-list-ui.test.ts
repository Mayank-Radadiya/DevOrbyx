import { describe, expect, it } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { RepoStatusBadge } from "../src/components/repos/repo-status-badge";
import { OrgOverviewView } from "../src/components/dashboard/org-overview-view";

describe("Task 172: Repository List UI & Ingestion Status Badges", () => {
  describe("RepoStatusBadge Unit Tests", () => {
    it("renders Ingesting... spinner badge for in_progress status", () => {
      const html = renderToString(React.createElement(RepoStatusBadge, { status: "in_progress" }));
      expect(html).toContain("Ingesting...");
      expect(html).toContain('data-testid="status-badge-in-progress"');
    });

    it("renders Ingesting... badge for pending status when ingestingOnPending is true", () => {
      const html = renderToString(
        React.createElement(RepoStatusBadge, { status: "pending", ingestingOnPending: true })
      );
      expect(html).toContain("Ingesting...");
      expect(html).toContain('data-testid="status-badge-in-progress"');
    });

    it("renders default Pending clock badge when ingestingOnPending is omitted", () => {
      const html = renderToString(React.createElement(RepoStatusBadge, { status: "pending" }));
      expect(html).toContain("Pending");
      expect(html).toContain('data-testid="status-badge-pending"');
    });

    it("renders Ready badge for completed status", () => {
      const html = renderToString(React.createElement(RepoStatusBadge, { status: "completed" }));
      expect(html).toContain("Ready");
      expect(html).toContain('data-testid="status-badge-completed"');
    });

    it("renders Ready badge for ready status", () => {
      const html = renderToString(React.createElement(RepoStatusBadge, { status: "ready" }));
      expect(html).toContain("Ready");
      expect(html).toContain('data-testid="status-badge-ready"');
    });

    it("renders Partial badge for partial_success status", () => {
      const html = renderToString(
        React.createElement(RepoStatusBadge, { status: "partial_success" })
      );
      expect(html).toContain("Partial");
      expect(html).toContain('data-testid="status-badge-partial-success"');
    });

    it("renders Error badge for failed and error statuses", () => {
      const failedHtml = renderToString(React.createElement(RepoStatusBadge, { status: "failed" }));
      expect(failedHtml).toContain("Error");
      expect(failedHtml).toContain('data-testid="status-badge-failed"');

      const errorHtml = renderToString(React.createElement(RepoStatusBadge, { status: "error" }));
      expect(errorHtml).toContain("Error");
      expect(errorHtml).toContain('data-testid="status-badge-error"');
    });
  });

  describe("Workspace overview activated repositories", () => {
    it("renders empty state message when repo list is empty", () => {
      const html = renderToString(
        React.createElement(OrgOverviewView, { orgId: "org-1", slug: "acme-corp" })
      );

      expect(html).not.toContain('data-testid="overview-activated-repos"');
      expect(html).toContain("No activity yet");
      expect(html).toContain('href="/dashboard/acme-corp/repos/connect"');
    });

    it("renders repository items with Ingesting... spinner for pending and in_progress repos", () => {
      const mockRepos = [
        { id: "repo-1", fullName: "acme/syncing-repo", ingestionStatus: "pending" },
        { id: "repo-2", fullName: "acme/indexing-repo", ingestionStatus: "in_progress" },
        { id: "repo-3", fullName: "acme/ready-repo", ingestionStatus: "completed" },
      ];

      const html = renderToString(
        React.createElement(OrgOverviewView, {
          orgId: "org-1",
          slug: "acme-corp",
          activatedRepos: mockRepos,
        })
      );

      expect(html).toContain('data-testid="overview-activated-repos"');
      expect(html).toContain("acme/syncing-repo");
      expect(html).toContain("acme/indexing-repo");
      expect(html).toContain("acme/ready-repo");

      // Verify links
      expect(html).toContain('href="/dashboard/acme-corp/repos/repo-1"');
      expect(html).toContain('href="/dashboard/acme-corp/repos/repo-2"');
      expect(html).toContain('href="/dashboard/acme-corp/repos/repo-3"');

      // Both pending and in_progress render "Ingesting..." on dashboard repo list
      expect(html.match(/data-testid="status-badge-in-progress"/g)).toHaveLength(2);
      expect(html).toContain("Ingesting...");
      expect(html).toContain("Ready");
    });
  });
});
