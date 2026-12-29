import { afterEach, describe, expect, it, spyOn } from "bun:test";
import * as navigation from "next/navigation";
import * as cache from "next/cache";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import RepoDependenciesPage, {
  generateMetadata,
} from "../src/app/dashboard/[slug]/repos/[repoId]/dependencies/page";
import {
  VulnerabilitySeverityBadge,
  VulnerabilityStatusBadge,
  VulnerabilityTable,
} from "../src/components/dependencies/vulnerability-table";
import { updateVulnerabilityStatus } from "../src/app/dashboard/[slug]/repos/[repoId]/dependencies/actions";
import { dependencyVulnerabilities, type DependencyVulnerability } from "../src/db";

// bun spyOn mutates the shared module namespace; restore so mocks do not
// leak into other test files during a full-suite run.
const spies: Array<{ mockRestore: () => void }> = [];
function trackedSpyOn<T extends object, K extends keyof T>(obj: T, key: K) {
  const mock = spyOn(obj, key);
  spies.push(mock);
  return mock;
}

afterEach(() => {
  for (const mock of spies) mock.mockRestore();
  spies.length = 0;
});

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  leftJoin: (table?: unknown, condition?: unknown) => MockDbChain;
  where: (condition?: unknown) => MockDbChain;
  orderBy: (order?: unknown) => Promise<unknown[]>;
  limit: (n: number) => Promise<unknown[]>;
};

type MockDbClient = {
  select: (fields?: unknown) => MockDbChain;
};
const dbMock = db as unknown as MockDbClient;

const testUserId = "u1111111-1111-1111-1111-111111111111";
const testOrgId = "o1111111-1111-1111-1111-111111111111";
const testRepoId = "a1111111-1111-4111-8111-111111111111";
const testVulnId = "b1111111-1111-4111-8111-111111111111";

const mockVulnerabilities: DependencyVulnerability[] = [
  {
    id: testVulnId,
    repoId: testRepoId,
    packageName: "lodash",
    version: "4.17.15",
    ecosystem: "npm",
    vulnerabilityId: "GHSA-p6rw-44q7-j72p",
    severity: "critical",
    fixedIn: "4.17.21",
    status: "open",
    createdAt: new Date("2026-08-20T10:00:00Z"),
    updatedAt: new Date("2026-08-20T10:00:00Z"),
  },
  {
    id: "v2222222-2222-2222-2222-222222222222",
    repoId: testRepoId,
    packageName: "requests",
    version: "2.20.0",
    ecosystem: "PyPI",
    vulnerabilityId: "CVE-2018-18074",
    severity: "high",
    fixedIn: "2.20.1",
    status: "open",
    createdAt: new Date("2026-08-21T10:00:00Z"),
    updatedAt: new Date("2026-08-21T10:00:00Z"),
  },
  {
    id: "v3333333-3333-3333-3333-333333333333",
    repoId: testRepoId,
    packageName: "express",
    version: "4.16.0",
    ecosystem: "npm",
    vulnerabilityId: "CVE-2022-24999",
    severity: "medium",
    fixedIn: "4.17.3",
    status: "resolved",
    createdAt: new Date("2026-08-15T10:00:00Z"),
    updatedAt: new Date("2026-08-22T10:00:00Z"),
  },
  {
    id: "v4444444-4444-4444-4444-444444444444",
    repoId: testRepoId,
    packageName: "qs",
    version: "6.5.2",
    ecosystem: "npm",
    vulnerabilityId: "CVE-2022-24999",
    severity: "low",
    fixedIn: null,
    status: "ignored",
    createdAt: new Date("2026-08-16T10:00:00Z"),
    updatedAt: new Date("2026-08-23T10:00:00Z"),
  },
];

describe("Task 131: Software Composition Analysis (SCA) Dashboard & Actions", () => {
  describe("Metadata Generation", () => {
    it("generates correct page metadata with org slug", async () => {
      const meta = await generateMetadata({
        params: Promise.resolve({ slug: "acme-corp", repoId: testRepoId }),
      });
      expect(meta.title).toBe("Dependency Vulnerabilities (SCA) | acme-corp | DevOrbyx");
      expect(meta.description).toContain("Software Composition Analysis");
    });
  });

  describe("Badge Rendering", () => {
    it("renders all severity variants properly", () => {
      const critHtml = renderToString(
        React.createElement(VulnerabilitySeverityBadge, { severity: "critical" })
      );
      expect(critHtml).toContain("Critical");

      const highHtml = renderToString(
        React.createElement(VulnerabilitySeverityBadge, { severity: "high" })
      );
      expect(highHtml).toContain("High");

      const medHtml = renderToString(
        React.createElement(VulnerabilitySeverityBadge, { severity: "medium" })
      );
      expect(medHtml).toContain("Medium");

      const lowHtml = renderToString(
        React.createElement(VulnerabilitySeverityBadge, { severity: "low" })
      );
      expect(lowHtml).toContain("Low");

      const unkHtml = renderToString(
        React.createElement(VulnerabilitySeverityBadge, { severity: "unknown" })
      );
      expect(unkHtml).toContain("Unknown");
    });

    it("renders all status variants properly", () => {
      const openHtml = renderToString(
        React.createElement(VulnerabilityStatusBadge, { status: "open" })
      );
      expect(openHtml).toContain("Open");

      const resHtml = renderToString(
        React.createElement(VulnerabilityStatusBadge, { status: "resolved" })
      );
      expect(resHtml).toContain("Resolved");

      const ignHtml = renderToString(
        React.createElement(VulnerabilityStatusBadge, { status: "ignored" })
      );
      expect(ignHtml).toContain("Ignored");
    });
  });

  describe("VulnerabilityTable Component", () => {
    it("renders table with package names, fixed_in, and severity badges", () => {
      const html = renderToString(
        React.createElement(VulnerabilityTable, {
          initialVulnerabilities: mockVulnerabilities,
          orgSlug: "acme-corp",
          repoId: testRepoId,
          canEdit: true,
        })
      );

      expect(html).toContain("lodash");
      expect(html).toContain("4.17.15");
      expect(html).toContain("4.17.21");
      expect(html).toContain("GHSA-p6rw-44q7-j72p");
      expect(html).toContain("requests");
      expect(html).toContain("CVE-2018-18074");
      expect(html).toContain("Critical");
      expect(html).toContain("High");
    });

    it("renders empty state message when no vulnerabilities match", () => {
      const html = renderToString(
        React.createElement(VulnerabilityTable, {
          initialVulnerabilities: [],
          orgSlug: "acme-corp",
          repoId: testRepoId,
          canEdit: true,
        })
      );

      expect(html).toContain("No dependency vulnerabilities found");
    });
  });

  describe("RepoDependenciesPage Server Component", () => {
    it("redirects unauthenticated users to /sign-in with callbackUrl", async () => {
      trackedSpyOn(authApi, "getSession").mockResolvedValue(null);

      let redirectedUrl = "";
      trackedSpyOn(navigation, "redirect").mockImplementation(((url: string) => {
        redirectedUrl = url;
        throw new Error(`NEXT_REDIRECT: ${url}`);
      }) as unknown as typeof navigation.redirect);

      try {
        await RepoDependenciesPage({
          params: Promise.resolve({ slug: "acme-corp", repoId: testRepoId }),
        });
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe(
        `/sign-in?callbackUrl=/dashboard/acme-corp/repos/${testRepoId}/dependencies`
      );
    });

    it("renders full dashboard page with summary statistics for authorized users", async () => {
      trackedSpyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "user@example.com" },
        session: { id: "sess_1", userId: testUserId },
      });

      let selectCallCount = 0;
      trackedSpyOn(dbMock, "select").mockImplementation(() => {
        selectCallCount++;
        if (selectCallCount === 1) {
          // org
          const chain: MockDbChain = {
            from: () => chain,
            leftJoin: () => chain,
            where: () => chain,
            orderBy: async () => [{ id: testOrgId, name: "Acme Corp", slug: "acme-corp" }],
            limit: async () => [{ id: testOrgId, name: "Acme Corp", slug: "acme-corp" }],
          };
          return chain;
        } else if (selectCallCount === 2) {
          // membership
          const chain: MockDbChain = {
            from: () => chain,
            leftJoin: () => chain,
            where: () => chain,
            orderBy: async () => [{ role: "maintainer" }],
            limit: async () => [{ role: "maintainer" }],
          };
          return chain;
        } else if (selectCallCount === 3) {
          // repo
          const chain: MockDbChain = {
            from: () => chain,
            leftJoin: () => chain,
            where: () => chain,
            orderBy: async () => [{ id: testRepoId, fullName: "acme/api", isActive: true }],
            limit: async () => [{ id: testRepoId, fullName: "acme/api", isActive: true }],
          };
          return chain;
        } else {
          // vulnerabilities query
          const chain: MockDbChain = {
            from: () => chain,
            leftJoin: () => chain,
            where: () => chain,
            orderBy: async () => mockVulnerabilities,
            limit: async () => mockVulnerabilities,
          };
          return chain;
        }
      });

      const pageComponent = await RepoDependenciesPage({
        params: Promise.resolve({ slug: "acme-corp", repoId: testRepoId }),
      });

      const html = renderToString(React.createElement("main", null, pageComponent));
      expect(html.match(/<main[ >]/g)).toHaveLength(1);

      expect(html).toContain("Software Composition Analysis (SCA)");
      expect(html).toContain("Open CVEs");
      expect(html).toContain("Critical / High");
      expect(html).toContain("lodash");
      expect(html).toContain("4.17.21");
    });
  });

  describe("Server Action: updateVulnerabilityStatus", () => {
    it.each([
      ["vulnerabilityId", "invalid-id", "ignored", "acme-corp", testRepoId],
      ["repoId", testVulnId, "ignored", "acme-corp", "invalid-id"],
      ["orgSlug", testVulnId, "ignored", "acme/corp", testRepoId],
      ["orgSlug", testVulnId, "ignored", " Acme-Corp ", testRepoId],
      ["newStatus", testVulnId, "invalid-status", "acme-corp", testRepoId],
    ] as const)(
      "rejects invalid %s before any database access",
      async (field, id, status, slug, repo) => {
        trackedSpyOn(authApi, "getSession").mockResolvedValue({ user: { id: testUserId } });
        const select = trackedSpyOn(dbMock, "select").mockImplementation(() => {
          throw new Error("Invalid input reached a database query");
        });
        const update = trackedSpyOn(db, "update").mockImplementation(() => {
          throw new Error("Invalid input reached a database write");
        });

        const result = await updateVulnerabilityStatus(
          id,
          status as DependencyVulnerability["status"],
          slug,
          repo
        );

        expect(result).toMatchObject({
          ok: false,
          error: "Invalid vulnerability update.",
          fieldErrors: { [field]: [expect.any(String)] },
        });
        expect(select).not.toHaveBeenCalled();
        expect(update).not.toHaveBeenCalled();
      }
    );

    it("lets a contributor update a vulnerability in their repository", async () => {
      trackedSpyOn(authApi, "getSession").mockResolvedValue({ user: { id: testUserId } });
      const select = trackedSpyOn(dbMock, "select");
      const rows = (result: unknown[]) =>
        ({
          from: () => ({ where: () => ({ limit: async () => result }) }),
        }) as unknown as MockDbChain;
      select
        .mockReturnValueOnce(rows([{ id: testOrgId }]))
        .mockReturnValueOnce(rows([{ role: "contributor" }]))
        .mockReturnValueOnce(rows([{ id: testRepoId }]));

      const set = trackedSpyOn(
        {
          set: (_data: { status: string; updatedAt: Date }) => ({
            where: () => ({ returning: async () => [{ id: testVulnId }] }),
          }),
        },
        "set"
      );
      const update = trackedSpyOn(db, "update").mockReturnValue({ set } as unknown as ReturnType<
        typeof db.update
      >);
      const revalidate = trackedSpyOn(cache, "revalidatePath").mockImplementation(() => {});

      expect(
        await updateVulnerabilityStatus(testVulnId, "ignored", "acme-corp", testRepoId)
      ).toEqual({ ok: true });
      expect(update).toHaveBeenCalledWith(dependencyVulnerabilities);
      expect(set).toHaveBeenCalledWith({ status: "ignored", updatedAt: expect.any(Date) });
      expect(revalidate).toHaveBeenCalledWith(
        `/dashboard/acme-corp/repos/${testRepoId}/dependencies`
      );
    });

    it("conceals organizations outside the caller’s memberships", async () => {
      trackedSpyOn(authApi, "getSession").mockResolvedValue({ user: { id: testUserId } });
      const select = trackedSpyOn(dbMock, "select");
      const rows = (result: unknown[]) =>
        ({
          from: () => ({ where: () => ({ limit: async () => result }) }),
        }) as unknown as MockDbChain;
      select
        .mockReturnValueOnce(rows([{ id: testOrgId }]))
        .mockReturnValueOnce(rows([]))
        .mockReturnValueOnce(rows([]));
      const update = trackedSpyOn(db, "update").mockImplementation(() => {
        throw new Error("An unauthorized action must not mutate vulnerabilities");
      });

      const denied = await updateVulnerabilityStatus(
        testVulnId,
        "ignored",
        "foreign-org",
        testRepoId
      );
      const missing = await updateVulnerabilityStatus(
        testVulnId,
        "ignored",
        "missing-org",
        testRepoId
      );

      expect(denied.ok).toBe(false);
      expect(missing).toEqual(denied);
      expect(update).not.toHaveBeenCalled();
    });

    it("rejects unauthenticated requests", async () => {
      trackedSpyOn(authApi, "getSession").mockResolvedValue(null);

      const result = await updateVulnerabilityStatus(
        testVulnId,
        "ignored",
        "acme-corp",
        testRepoId
      );

      expect(result.ok).toBe(false);
      expect(result.error).toContain("Unauthorized");
    });
  });
});
