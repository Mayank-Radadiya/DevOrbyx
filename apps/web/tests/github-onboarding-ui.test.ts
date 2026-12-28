import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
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
    let selectSpy: ReturnType<typeof spyOn>;

    beforeEach(() => {
      selectSpy = spyOn(db, "select").mockImplementation((() => {
        const chain: any = {
          from: () => chain,
          where: () => chain,
          limit: async () => [
            {
              id: testOrgId,
              name: "Acme Corp",
              slug: testOrgSlug,
              githubInstallationId: "123456",
              createdAt: new Date(),
              role: "owner",
            },
          ],
        };
        return chain;
      }) as any);
    });

    afterEach(() => {
      selectSpy?.mockRestore();
    });

    it("generates correct metadata for the GitHub settings page", async () => {
      const metadata = await generateMetadata({
        params: Promise.resolve({ slug: testOrgSlug }),
        searchParams: Promise.resolve({}),
      });

      expect(metadata.title).toBe(`GitHub App Integration | ${testOrgSlug} | DevOrbyx`);
    });

    it("redirects unauthenticated users to /sign-in", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce(null);

      try {
        await GitHubSettingsPage({
          params: Promise.resolve({ slug: testOrgSlug }),
          searchParams: Promise.resolve({}),
        });
        expect(true).toBe(false); // Should have redirected
      } catch (err: any) {
        // Next.js redirect throws NEXT_REDIRECT
        expect(err?.message).toContain("NEXT_REDIRECT");
      } finally {
        getSessionSpy.mockRestore();
      }
    });

    it("renders sync success banner when sync=success query param is present", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: { id: testUserId },
      });

      let callCount = 0;
      selectSpy.mockRestore();
      selectSpy = spyOn(db, "select").mockImplementation((() => {
        callCount++;
        const chain: any = {
          from: () => chain,
          where: () => chain,
          limit: async () => {
            if (callCount === 1) {
              return [
                {
                  id: testOrgId,
                  name: "Acme Corp",
                  slug: testOrgSlug,
                  githubInstallationId: "123456",
                  createdAt: new Date(),
                },
              ];
            }
            if (callCount === 2) {
              return [{ role: "owner" }];
            }
            return [];
          },
        };
        if (callCount === 3) {
          chain.then = (resolve: any) =>
            resolve([
              {
                id: "repo-1",
                githubRepoId: "987",
                fullName: "acme-corp/web",
                defaultBranch: "main",
                isActive: true,
                ingestionStatus: "ready",
                createdAt: new Date(),
              },
            ]);
        }
        return chain;
      }) as any);

      try {
        const page = await GitHubSettingsPage({
          params: Promise.resolve({ slug: testOrgSlug }),
          searchParams: Promise.resolve({ sync: "success" }),
        });

        const html = renderToString(page);
        expect(html).toContain("sync-success-banner");
        expect(html).toContain("GitHub App successfully installed and synced!");
        expect(html).toContain("acme-corp/web");
        expect(html).toContain("Installation ID: 123456");
      } finally {
        getSessionSpy.mockRestore();
      }
    });

    it("renders sync error banner when sync=error query param is present", async () => {
      const getSessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: { id: testUserId },
      });

      let callCount = 0;
      selectSpy.mockRestore();
      selectSpy = spyOn(db, "select").mockImplementation((() => {
        callCount++;
        const chain: any = {
          from: () => chain,
          where: () => chain,
          limit: async () => {
            if (callCount === 1) {
              return [
                {
                  id: testOrgId,
                  name: "Acme Corp",
                  slug: testOrgSlug,
                  githubInstallationId: "123456",
                  createdAt: new Date(),
                },
              ];
            }
            return [{ role: "owner" }];
          },
        };
        if (callCount === 3) {
          chain.then = (resolve: any) => resolve([]);
        }
        return chain;
      }) as any);

      try {
        const page = await GitHubSettingsPage({
          params: Promise.resolve({ slug: testOrgSlug }),
          searchParams: Promise.resolve({ sync: "error" }),
        });

        const html = renderToString(page);
        expect(html).toContain("sync-error-banner");
        expect(html).toContain("Repository synchronization notice");
      } finally {
        getSessionSpy.mockRestore();
      }
    });
  });
});
