import { describe, expect, it, spyOn, mock, afterEach } from "bun:test";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { InstallGitHubAppButton } from "../src/components/orgs/install-github-app-button";
import GitHubSettingsPage, {
  generateMetadata,
} from "../src/app/dashboard/[slug]/settings/github/page";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "u1111111-1111-1111-1111-111111111111";
const testOrgId = "o1111111-1111-1111-1111-111111111111";
const testOrgSlug = "acme-corp";

describe("Task 169: GitHub Installation UI Component & Settings Page", () => {
  describe("InstallGitHubAppButton Component", () => {
    it("starts install through the server state endpoint", () => {
      const html = renderToString(
        React.createElement(InstallGitHubAppButton, {
          orgId: testOrgId,
        })
      );

      expect(html).toContain("Install GitHub App");
      expect(html).toContain('data-testid="install-github-app-button"');
      expect(html).toContain(`href="/api/github/install-state?orgId=${testOrgId}"`);
    });

    it("renders disabled state when disabled prop is true", () => {
      const html = renderToString(
        React.createElement(InstallGitHubAppButton, {
          orgId: testOrgId,
          disabled: true,
        })
      );

      expect(html).toContain("disabled");
    });
  });

  describe("GitHubSettingsPage Server Component (/dashboard/[slug]/settings/github)", () => {
    const params = Promise.resolve({ slug: testOrgSlug });
    const repo = {
      id: "repo-1",
      githubRepoId: "987",
      fullName: "acme-corp/web",
      defaultBranch: "main",
      isActive: true,
      ingestionStatus: "ready",
    };

    afterEach(() => {
      mock.restore();
    });

    function mockWorkspace({
      role = "owner",
      githubInstallationId = "123456",
      repositories = [repo],
    }: {
      role?: "owner" | "maintainer";
      githubInstallationId?: string | null;
      repositories?: (typeof repo)[];
    } = {}) {
      const org = { id: testOrgId, name: "Acme Corp", slug: testOrgSlug, githubInstallationId };
      const selectLimited = (row: typeof org | { role: string }) => ({
        from: () => ({ where: () => ({ limit: async () => [row] }) }),
      });
      const selectRepos = { from: () => ({ where: async () => repositories }) };
      spyOn(authApi, "getSession").mockResolvedValue({ user: { id: testUserId } });
      spyOn(db, "select")
        .mockReturnValueOnce(selectLimited(org) as unknown as ReturnType<typeof db.select>)
        .mockReturnValueOnce(selectLimited({ role }) as unknown as ReturnType<typeof db.select>)
        .mockReturnValueOnce(selectRepos as unknown as ReturnType<typeof db.select>);
    }

    it("generates correct metadata for the GitHub settings page", async () => {
      const metadata = await generateMetadata({ params, searchParams: Promise.resolve({}) });
      expect(metadata.title).toBe(`GitHub App Integration | ${testOrgSlug} | DevOrbyx`);
    });

    it("redirects unauthenticated users to /sign-in", async () => {
      spyOn(authApi, "getSession").mockResolvedValue(null);
      await expect(
        GitHubSettingsPage({ params, searchParams: Promise.resolve({}) })
      ).rejects.toThrow("NEXT_REDIRECT");
    });

    it("renders sync success banner when sync=success query param is present", async () => {
      mockWorkspace();
      const page = await GitHubSettingsPage({
        params,
        searchParams: Promise.resolve({ sync: "success" }),
      });
      const html = renderToString(page);

      expect(html).not.toMatch(/<main[ >]/);
      expect(html.match(/<h1[ >]/g)).toHaveLength(1);
      expect(html).toContain(">GitHub App Integration</h1>");
      expect(html).toContain('<nav aria-label="Breadcrumb">');
      expect(html).toContain('role="status"');
      expect(html).toContain("focus-visible:ring-ring");
      expect(html).toContain("sync-success-banner");
      expect(html).toContain('href="/dashboard/acme-corp/repos/connect"');
      expect(html).toContain('href="/dashboard/acme-corp/repos/repo-1"');
      expect(html).toContain("GitHub App successfully installed and synced!");
      expect(html).toContain("acme-corp/web");
      expect(html).toContain("Installation ID: 123456");
    });

    it("renders sync error banner when sync=error query param is present", async () => {
      mockWorkspace({ repositories: [] });
      const page = await GitHubSettingsPage({
        params,
        searchParams: Promise.resolve({ sync: "error" }),
      });
      const html = renderToString(page);

      expect(html).toContain('role="alert"');
      expect(html).toContain("sync-error-banner");
      expect(html).toContain('data-slot="empty-state"');
      expect(html).toContain("No repositories have been synchronized yet.");
      expect(html).toContain("Repository synchronization notice");
    });

    it.each(["owner", "maintainer"] as const)(
      "keeps the install gate for an unconnected %s",
      async (role) => {
        mockWorkspace({ role, githubInstallationId: null, repositories: [] });
        const page = await GitHubSettingsPage({ params, searchParams: Promise.resolve({}) });
        const html = renderToString(page);

        expect(html).toContain("Not Installed");
        if (role === "owner") {
          expect(html).toContain('data-testid="install-github-app-button"');
          expect(html).toContain(`href="/api/github/install-state?orgId=${testOrgId}"`);
        } else {
          expect(html).not.toContain('data-testid="install-github-app-button"');
          expect(html).toContain("Owner permissions required to install the GitHub App.");
        }
      }
    );
  });
});
