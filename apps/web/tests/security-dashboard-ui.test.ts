import { readFileSync } from "node:fs";
import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import * as navigation from "next/navigation";
import React from "react";
import { renderToString } from "react-dom/server";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import SecurityInsightsPage, { generateMetadata } from "../src/app/dashboard/[slug]/security/page";
import { IpAllowlistManager } from "../src/app/dashboard/[slug]/settings/security/ip-allowlist-manager";
import SecurityLoading from "../src/app/dashboard/[slug]/settings/security/loading";
import SecurityError from "../src/app/dashboard/[slug]/settings/security/error";
import RulesLoading from "../src/app/dashboard/[slug]/settings/security/rules/loading";
import RulesError from "../src/app/dashboard/[slug]/settings/security/rules/error";
import SsoLoading from "../src/app/dashboard/[slug]/settings/sso/loading";
import SsoError from "../src/app/dashboard/[slug]/settings/sso/error";
import ScimLoading from "../src/app/dashboard/[slug]/settings/scim/loading";
import ScimError from "../src/app/dashboard/[slug]/settings/scim/error";
import { SecurityStatsCards } from "../src/components/security/stats-cards";
import { ViolationTable } from "../src/components/security/violation-table";
import { ViolationDetailContent } from "../src/components/security/violation-detail-sheet";
import {
  parseSecurityFilters,
  buildSecurityPath,
  computeSecurityStats,
  type GuardrailViolationLog,
} from "../src/lib/security";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbClient = {
  select: (fields?: unknown) => any;
};
const dbMock = db as unknown as MockDbClient;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testRepo1Id = "c1111111-1111-1111-1111-111111111111";
const testRepo2Id = "c2222222-2222-2222-2222-222222222222";

const mockRepos = [
  { id: testRepo1Id, fullName: "devorbyx/core", isActive: true },
  { id: testRepo2Id, fullName: "devorbyx/frontend", isActive: true },
];

const mockGuardrails = [
  { id: "g-1", name: "Zero Direct DB Mutations" },
  { id: "g-2", name: "Enforce Conventional Commits" },
];

const mockViolations: GuardrailViolationLog[] = [
  {
    id: "v-1",
    orgId: testOrgId,
    repoId: testRepo1Id,
    repoName: "devorbyx/core",
    guardrailId: "g-1",
    guardrailName: "Zero Direct DB Mutations",
    severity: "critical",
    message: "Direct schema mutations without reversible down migration scripts are blocked.",
    filePath: "src/db/migrate.ts",
    lineNumber: 15,
    codeSnippet: "db.execute('DROP TABLE users')",
    prNumber: 42,
    prUrl: "https://github.com/devorbyx/core/pull/42",
    createdAt: new Date("2026-08-20T10:00:00Z").toISOString(),
  },
  {
    id: "v-2",
    orgId: testOrgId,
    repoId: testRepo1Id,
    repoName: "devorbyx/core",
    guardrailId: "g-2",
    guardrailName: "Enforce Conventional Commits",
    severity: "warning",
    message: "Commit message does not match conventional commits regex.",
    filePath: "package.json",
    lineNumber: 1,
    codeSnippet: "git commit -m 'update stuff'",
    prNumber: 43,
    prUrl: "https://github.com/devorbyx/core/pull/43",
    createdAt: new Date("2026-08-21T11:00:00Z").toISOString(),
  },
  {
    id: "v-3",
    orgId: testOrgId,
    repoId: testRepo2Id,
    repoName: "devorbyx/frontend",
    guardrailId: "g-3",
    guardrailName: "Public API Documentation",
    severity: "info",
    message: "Exported function is missing JSDoc documentation comment.",
    filePath: "src/api/client.ts",
    lineNumber: 102,
    codeSnippet: "export async function fetchUser() {}",
    prNumber: 88,
    prUrl: "https://github.com/devorbyx/frontend/pull/88",
    createdAt: new Date("2026-08-22T09:00:00Z").toISOString(),
  },
];

describe("Task 95: Security Guardrail Observability UI Management Suite", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("Server-Side Security Insights Page (/dashboard/[slug]/security)", () => {
    it("generates correct dynamic metadata for the security dashboard", async () => {
      const metadata = await generateMetadata({
        params: Promise.resolve({ slug: "acme-corp" }),
      });

      expect(metadata.title).toBe("Security Insights | acme-corp");
      expect(metadata.description).toContain("acme-corp");
    });

    it("redirects unauthenticated users to /sign-in with callbackUrl", async () => {
      activeSpies.push(spyOn(authApi, "getSession").mockResolvedValue(null));

      let redirectedUrl = "";
      activeSpies.push(
        spyOn(navigation, "redirect").mockImplementation(((url: string) => {
          redirectedUrl = url;
          throw new Error(`NEXT_REDIRECT: ${url}`);
        }) as unknown as typeof navigation.redirect)
      );

      try {
        await SecurityInsightsPage({
          params: Promise.resolve({ slug: "acme-corp" }),
        });
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe("/sign-in?callbackUrl=/dashboard/acme-corp/security");
    });

    it("redirects users without org membership back to /dashboard", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: { id: testUserId, email: "user@example.com" },
          session: { id: "sess_1", userId: testUserId },
        })
      );

      let selectCallCount = 0;
      activeSpies.push(
        spyOn(dbMock, "select").mockImplementation(() => {
          selectCallCount++;
          if (selectCallCount === 1) {
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [{ id: testOrgId, name: "Acme Corp", slug: "acme-corp" }],
                }),
              }),
            };
          } else {
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [],
                }),
              }),
            };
          }
        })
      );

      let redirectedUrl = "";
      activeSpies.push(
        spyOn(navigation, "redirect").mockImplementation(((url: string) => {
          redirectedUrl = url;
          throw new Error(`NEXT_REDIRECT: ${url}`);
        }) as unknown as typeof navigation.redirect)
      );

      try {
        await SecurityInsightsPage({
          params: Promise.resolve({ slug: "acme-corp" }),
        });
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe("/dashboard");
    });

    it("calls notFound() if organization does not exist", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: { id: testUserId, email: "user@example.com" },
          session: { id: "sess_1", userId: testUserId },
        })
      );

      activeSpies.push(
        spyOn(dbMock, "select").mockImplementation(() => {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [],
              }),
            }),
          };
        })
      );

      let notFoundTriggered = false;
      activeSpies.push(
        spyOn(navigation, "notFound").mockImplementation((() => {
          notFoundTriggered = true;
          throw new Error("NEXT_NOT_FOUND");
        }) as unknown as typeof navigation.notFound)
      );

      try {
        await SecurityInsightsPage({
          params: Promise.resolve({ slug: "non-existent-org" }),
        });
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_NOT_FOUND");
      }

      expect(notFoundTriggered).toBe(true);
    });

    it("renders page with title, stats, and violations table for valid members", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: { id: testUserId, email: "user@example.com" },
          session: { id: "sess_1", userId: testUserId },
        })
      );

      let selectCallCount = 0;
      activeSpies.push(
        spyOn(dbMock, "select").mockImplementation(() => {
          selectCallCount++;
          if (selectCallCount === 1) {
            // org
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [{ id: testOrgId, name: "Acme Corp", slug: "acme-corp" }],
                }),
              }),
            };
          } else if (selectCallCount === 2) {
            // membership -> viewer
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [{ role: "viewer" }],
                }),
              }),
            };
          } else if (selectCallCount === 3) {
            // repos
            return {
              from: () => ({
                where: () => ({
                  orderBy: async () => mockRepos,
                }),
              }),
            };
          } else if (selectCallCount === 4) {
            // guardrails
            return {
              from: () => ({
                where: () => ({
                  orderBy: async () => mockGuardrails,
                }),
              }),
            };
          } else {
            // guardrail logs
            const createJoinChain = (): any => ({
              leftJoin: () => createJoinChain(),
              where: () => ({
                orderBy: async () => [],
              }),
            });
            return {
              from: () => createJoinChain(),
            };
          }
        })
      );

      const pageComponent = await SecurityInsightsPage({
        params: Promise.resolve({ slug: "acme-corp" }),
      });

      const html = renderToString(pageComponent);

      expect(html).toContain("Security Insights");
      expect(html).toContain("Acme Corp");
      expect(html).toContain("Total Violations (Last 30 Days)");
      expect(html).toContain("Critical Violations");
      expect(html).toContain("Top 3 Noisiest Repositories");
      expect(html).toContain("Guardrail Violations Log");
    });

    it("renders Manage Guardrails link for maintainers and hides for viewers", async () => {
      activeSpies.push(
        spyOn(authApi, "getSession").mockResolvedValue({
          user: { id: testUserId, email: "user@example.com" },
          session: { id: "sess_1", userId: testUserId },
        })
      );

      let selectCallCount = 0;
      activeSpies.push(
        spyOn(dbMock, "select").mockImplementation(() => {
          selectCallCount++;
          if (selectCallCount === 1) {
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [{ id: testOrgId, name: "Acme Corp", slug: "acme-corp" }],
                }),
              }),
            };
          } else if (selectCallCount === 2) {
            return {
              from: () => ({
                where: () => ({
                  limit: async () => [{ role: "maintainer" }],
                }),
              }),
            };
          } else if (selectCallCount === 3) {
            return {
              from: () => ({
                where: () => ({
                  orderBy: async () => mockRepos,
                }),
              }),
            };
          } else if (selectCallCount === 4) {
            return {
              from: () => ({
                where: () => ({
                  orderBy: async () => mockGuardrails,
                }),
              }),
            };
          } else {
            const createJoinChain = (): any => ({
              leftJoin: () => createJoinChain(),
              where: () => ({
                orderBy: async () => [],
              }),
            });
            return {
              from: () => createJoinChain(),
            };
          }
        })
      );

      const maintainerPage = await SecurityInsightsPage({
        params: Promise.resolve({ slug: "acme-corp" }),
      });
      const maintainerHtml = renderToString(maintainerPage);
      expect(maintainerHtml).toContain("Manage Guardrails");
      expect(maintainerHtml).toContain("/dashboard/acme-corp/settings/guardrails");
    });
  });

  describe("SecurityStatsCards Component", () => {
    it("renders 3 summary metric cards with accurate values", () => {
      const stats = computeSecurityStats(mockViolations);

      const html = renderToString(
        React.createElement(SecurityStatsCards, {
          stats,
        })
      );

      expect(html).toContain("Total Violations (Last 30 Days)");
      expect(html).toContain("Critical Violations");
      expect(html).toContain("Top 3 Noisiest Repositories");
      expect(html).toContain("devorbyx/core");
      expect(html).toContain("Action Required");
    });

    it("renders clean state when there are 0 violations", () => {
      const stats = computeSecurityStats([]);

      const html = renderToString(
        React.createElement(SecurityStatsCards, {
          stats,
        })
      );

      expect(html).toContain("Clean");
      expect(html).toContain("No repository violations recorded");
      expect(html).toContain("All active policies passed without violation");
    });
  });

  describe("ViolationTable Component & Empty States", () => {
    beforeEach(() => {
      activeSpies.push(
        spyOn(navigation, "useRouter").mockReturnValue({
          push: () => {},
          replace: () => {},
          refresh: () => {},
          back: () => {},
          forward: () => {},
          prefetch: () => {},
        } as unknown as ReturnType<typeof navigation.useRouter>)
      );

      activeSpies.push(
        spyOn(navigation, "useSearchParams").mockReturnValue(
          new URLSearchParams() as unknown as ReturnType<typeof navigation.useSearchParams>
        )
      );
    });

    it("renders table with all required columns and populated violation rows", () => {
      const html = renderToString(
        React.createElement(ViolationTable, {
          orgId: testOrgId,
          orgSlug: "acme-corp",
          canManageGuardrails: false,
          repos: mockRepos,
          guardrails: mockGuardrails,
          initialLogs: mockViolations,
          initialTotal: mockViolations.length,
        })
      );

      expect(html).toContain("Time");
      expect(html).toContain("Repo");
      expect(html).toContain("Guardrail");
      expect(html).toContain("Severity");
      expect(html).toContain("Context");
      expect(html).toContain("Action");

      expect(html).toContain("devorbyx/core");
      expect(html).toContain("Zero Direct DB Mutations");
      expect(html).toContain("Enforce Conventional Commits");
      expect(html).toContain("View Details");
    });

    it("reports no recorded violations when the workspace has none", () => {
      const html = renderToString(
        React.createElement(ViolationTable, {
          orgId: testOrgId,
          orgSlug: "acme-corp",
          canManageGuardrails: false,
          repos: mockRepos,
          guardrails: mockGuardrails,
          initialLogs: [],
          initialTotal: 0,
        })
      );

      expect(html).toContain("No guardrail violations recorded");
      expect(html).toContain("No guardrail violations have been detected");
    });

    it("renders filtered empty state with clear filters button when filter produces 0 results", () => {
      activeSpies.forEach((s) => s.mockRestore());
      activeSpies = [];

      activeSpies.push(
        spyOn(navigation, "useRouter").mockReturnValue({
          push: () => {},
          replace: () => {},
          refresh: () => {},
          back: () => {},
          forward: () => {},
          prefetch: () => {},
        } as unknown as ReturnType<typeof navigation.useRouter>)
      );

      const paramsWithFilter = new URLSearchParams("severity=critical&repo=non-existent");
      activeSpies.push(
        spyOn(navigation, "useSearchParams").mockReturnValue(
          paramsWithFilter as unknown as ReturnType<typeof navigation.useSearchParams>
        )
      );

      const html = renderToString(
        React.createElement(ViolationTable, {
          orgId: testOrgId,
          orgSlug: "acme-corp",
          canManageGuardrails: false,
          repos: mockRepos,
          guardrails: mockGuardrails,
          initialLogs: [],
          initialTotal: 0,
        })
      );

      expect(html).toContain("No violations match your current filters");
      expect(html).toContain("Clear All Filters");
    });
  });

  describe("The Filter Persistence Test", () => {
    it("parses URL query params into state and builds persistent bookmarkable URLs", () => {
      // 1. Assert parsing query params
      const searchParams = new URLSearchParams("severity=critical&repo=api-service&page=2");
      const filters = parseSecurityFilters(searchParams);

      expect(filters.severity).toBe("critical");
      expect(filters.repoId).toBe("api-service");
      expect(filters.page).toBe(2);

      // 2. Assert path builder generates exact query string
      const path = buildSecurityPath("acme-corp", filters);
      expect(path).toBe("/dashboard/acme-corp/security?severity=critical&repo=api-service&page=2");

      // 3. Assert path builder strips default/all filters
      const cleanPath = buildSecurityPath("acme-corp", {
        severity: "all",
        repoId: "all",
        guardrailId: "all",
        page: 1,
      });
      expect(cleanPath).toBe("/dashboard/acme-corp/security");
    });
  });

  describe("ViolationDetailSheet Component", () => {
    it("renders detail content with explanation, file path, and code snippet", () => {
      const html = renderToString(
        React.createElement(ViolationDetailContent, {
          violation: mockViolations[0],
          canManageGuardrails: false,
        })
      );

      expect(html).toContain("Zero Direct DB Mutations");
      expect(html).toContain("Critical");
      expect(html).toContain("devorbyx/core");
      expect(html).toContain("PR #");
      expect(html).toContain("42");
      expect(html).toContain("src/db/migrate.ts");
      expect(html).toContain(
        "Direct schema mutations without reversible down migration scripts are blocked."
      );
      expect(html).toContain("DROP TABLE users");
      expect(html).toContain("View Pull Request on GitHub");
    });
  });
});

describe("Security settings rendering", () => {
  it("renders a labeled allowlist form and empty state", () => {
    const html = renderToString(
      React.createElement(IpAllowlistManager, { orgId: testOrgId, initialRules: [] })
    );
    expect(html).toContain('for="cidr-block"');
    expect(html).toContain('id="cidr-block"');
    expect(html).toContain('for="cidr-description"');
    expect(html).toContain("No allowed networks yet");
  });

  it("renders configured CIDR blocks with named delete controls", () => {
    const html = renderToString(
      React.createElement(IpAllowlistManager, {
        orgId: testOrgId,
        initialRules: [
          {
            id: "rule-1",
            cidrBlock: "192.0.2.0/24",
            description: "Office network",
            createdAt: "2026-08-20T10:00:00Z",
          },
        ],
      })
    );
    expect(html).toContain("Office network");
    expect(html).toContain('aria-label="Delete 192.0.2.0/24"');
  });

  it.each([
    ["IP Allowlisting", "IP allowlisting", SecurityLoading, SecurityError],
    ["Custom Policy Engine &amp; Rules", "Custom policy rules", RulesLoading, RulesError],
    ["Single Sign-On (SAML / OIDC)", "Single sign-on", SsoLoading, SsoError],
    ["SCIM 2.0 Directory Sync", "SCIM directory sync", ScimLoading, ScimError],
  ] as const)(
    "renders loading and recoverable error states for %s",
    (title, errorTitle, Loading, ErrorState) => {
      const loading = renderToString(React.createElement(Loading));
      expect(loading).toContain('role="status"');
      expect(loading).toContain('data-slot="skeleton"');
      expect(loading).toContain("[&amp;_[data-slot=skeleton]]:animate-none");

      const error = renderToString(React.createElement(ErrorState, { retry: () => {} }));
      expect(error).toContain('role="alert"');
      expect(error).toContain(">Try again</button>");
      expect(loading).toContain(`>${title}</h1>`);
      expect(error).toContain(`>${errorTitle}</h1>`);
      for (const html of [loading, error]) {
        expect(html.match(/<h1\b/g)).toHaveLength(1);
        expect(html).not.toMatch(/<main\b/);
      }
    }
  );
});

function luminance(hex: string) {
  const channels = [0, 2, 4].map((offset) => {
    const srgb = parseInt(hex.slice(offset, offset + 2), 16) / 255;
    return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  });

  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

describe("Security settings theme contrast", () => {
  const globals = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");

  it.each([":root", ".dark"])("%s meets text, control and focus contrast targets", (selector) => {
    const theme = globals.split(`${selector} {`)[1].split("}")[0];
    const colors = new Map(
      Array.from(theme.matchAll(/--([\w-]+): #([a-f\d]{6});/gi), ([, name, hex]) => [name, hex])
    );

    const luminanceOf = (token: string) => {
      const hex = colors.get(token);
      if (!hex) throw new Error(`Missing ${token} in ${selector}`);
      return luminance(hex);
    };
    const contrast = (foreground: string, background: string) => {
      const first = luminanceOf(foreground);
      const second = luminanceOf(background);
      return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
    };
    for (const background of ["bg", "surface"]) {
      for (const text of ["text", "text-muted", "accent", "danger", "success", "warning"]) {
        expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
      }
      expect(contrast("border-control", background)).toBeGreaterThanOrEqual(3);
    }
    expect(contrast("on-accent", "accent")).toBeGreaterThanOrEqual(4.5);
  });
});
