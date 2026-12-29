import { afterEach, describe, expect, it, spyOn } from "bun:test";
import * as navigation from "next/navigation";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { NextRequest } from "next/server";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import { POST as testRuleHandler } from "../src/app/api/rules/test/route";
import CustomRulesSettingsPage, {
  generateMetadata,
} from "../src/app/dashboard/[slug]/settings/security/rules/page";
import {
  CustomRulesTable,
  RuleSeverityBadge,
} from "../src/components/security/rules/custom-rules-table";
import {
  createCustomRule,
  deleteCustomRule,
  toggleCustomRuleActive,
  updateCustomRule,
} from "../src/app/dashboard/[slug]/settings/security/rules/actions";
import type { CustomRule } from "../src/db";

// bun spyOn mutates the shared module namespace; restore so mocks do not
// leak into other test files during a full-suite run.
const spies: any[] = [];
const trackedSpyOn: typeof spyOn = ((obj: any, key: string) => {
  const mock = spyOn(obj, key);
  spies.push(mock);
  return mock;
}) as typeof spyOn;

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
  orderBy: (order?: unknown) => any;
  limit: (n: number) => Promise<unknown[]>;
};

type MockDbClient = {
  select: (fields?: unknown) => MockDbChain;
  insert: (table?: unknown) => {
    values: (vals: unknown) => { returning: () => Promise<unknown[]> };
  };
  update: (table?: unknown) => {
    set: (vals: unknown) => {
      where: (cond: unknown) => { returning: (fields?: unknown) => Promise<unknown[]> };
    };
  };
  delete: (table?: unknown) => {
    where: (cond: unknown) => { returning: (fields?: unknown) => Promise<unknown[]> };
  };
};
const dbMock = db as unknown as MockDbClient;

const testUserId = "u1111111-1111-1111-1111-111111111111";
const testOrgId = "o1111111-1111-1111-1111-111111111111";
const testRuleId = "cr111111-1111-1111-1111-111111111111";

const mockCustomRules: CustomRule[] = [
  {
    id: testRuleId,
    orgId: testOrgId,
    name: "Ban MD5 Hashing",
    description: "MD5 is insecure. Use SHA-256 instead.",
    regexPattern: "hashlib\\.md5\\(",
    fileGlob: "*.py",
    severity: "high",
    isActive: true,
    createdAt: new Date("2026-08-20T10:00:00Z"),
    updatedAt: new Date("2026-08-20T10:00:00Z"),
  },
  {
    id: "cr222222-2222-2222-2222-222222222222",
    orgId: testOrgId,
    name: "Ban Insecure Eval",
    description: "eval() executes arbitrary strings.",
    regexPattern: "\\beval\\(",
    fileGlob: "src/**/*.js",
    severity: "critical",
    isActive: false,
    createdAt: new Date("2026-08-21T10:00:00Z"),
    updatedAt: new Date("2026-08-21T10:00:00Z"),
  },
];

describe("Task 132: Custom Policy Engine & Rule Builder UI Suite", () => {
  describe("API Route: POST /api/rules/test", () => {
    it("returns 401 Unauthorized for unauthenticated requests", async () => {
      trackedSpyOn(authApi, "getSession").mockResolvedValueOnce(null);

      const req = new NextRequest("http://localhost/api/rules/test", {
        method: "POST",
        body: JSON.stringify({ pattern: "hashlib\\.md5\\(", text: "hashlib.md5(b'123')" }),
      });

      const res = await testRuleHandler(req);
      expect(res.status).toBe(401);
      const json = await res.json();
      expect(json.error).toContain("Unauthorized");
    });

    it("evaluates matching patterns and returns line/col locations", async () => {
      trackedSpyOn(authApi, "getSession").mockResolvedValueOnce({
        user: { id: testUserId, email: "dev@example.com" },
        session: { id: "sess_1", userId: testUserId },
      });

      const sample = "import os\nimport hashlib\n\nhash = hashlib.md5(b'pw')\n";
      const req = new NextRequest("http://localhost/api/rules/test", {
        method: "POST",
        body: JSON.stringify({ pattern: "hashlib\\.md5\\(", text: sample }),
      });

      const res = await testRuleHandler(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.valid).toBe(true);
      expect(json.count).toBe(1);
      expect(json.matches[0].match).toBe("hashlib.md5(");
      expect(json.matches[0].line).toBe(4);
    });

    it("handles invalid regex patterns gracefully without throwing 500", async () => {
      trackedSpyOn(authApi, "getSession").mockResolvedValueOnce({
        user: { id: testUserId, email: "dev@example.com" },
        session: { id: "sess_1", userId: testUserId },
      });

      const req = new NextRequest("http://localhost/api/rules/test", {
        method: "POST",
        body: JSON.stringify({ pattern: "[unclosed-bracket", text: "sample text" }),
      });

      const res = await testRuleHandler(req);
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.valid).toBe(false);
      expect(json.error).toBeDefined();
    });
  });

  describe("Metadata Generation", () => {
    it("generates correct page metadata with org slug", async () => {
      const meta = await generateMetadata({
        params: Promise.resolve({ slug: "acme-corp" }),
      });
      expect(meta.title).toBe("Custom Policy Engine & Rules | acme-corp | DevOrbyx");
      expect(meta.description).toContain("acme-corp");
    });
  });

  describe("Badge & Table UI Components", () => {
    it("renders all severity badge variants", () => {
      const crit = renderToString(React.createElement(RuleSeverityBadge, { severity: "critical" }));
      expect(crit).toContain("Critical");

      const high = renderToString(React.createElement(RuleSeverityBadge, { severity: "high" }));
      expect(high).toContain("High");

      const med = renderToString(React.createElement(RuleSeverityBadge, { severity: "medium" }));
      expect(med).toContain("Medium");

      const low = renderToString(React.createElement(RuleSeverityBadge, { severity: "low" }));
      expect(low).toContain("Low");
    });

    it("offers a creation action in the empty state for managers only", () => {
      for (const canManage of [true, false]) {
        const html = renderToString(
          React.createElement(CustomRulesTable, {
            initialRules: [],
            orgSlug: "acme-corp",
            canManage,
          })
        );
        expect(html).toContain("No custom policy rules found");
        expect(html.includes("Create First Rule")).toBe(canManage);
      }
    });

    it("renders custom rules table with names, globs, and patterns", () => {
      const html = renderToString(
        React.createElement(CustomRulesTable, {
          initialRules: mockCustomRules,
          orgSlug: "acme-corp",
          canManage: true,
        })
      );

      expect(html).toContain("Ban MD5 Hashing");
      expect(html).toContain("Ban Insecure Eval");
      expect(html).toContain('aria-label="Search rules"');
      expect(html).toContain('aria-label="Filter by severity"');
      expect(html).toContain('aria-label="Enable Ban MD5 Hashing"');
      expect(html).toContain('aria-label="Scrollable custom security rules table"');
      expect(html).toContain("*.py");
      expect(html).toContain("src/**/*.js");
      expect(html).toContain("Critical");
      expect(html).toContain("High");
    });
  });

  describe("Page Server Component: CustomRulesSettingsPage", () => {
    it("redirects unauthenticated users to /sign-in", async () => {
      trackedSpyOn(authApi, "getSession").mockResolvedValue(null);

      let redirectedUrl = "";
      trackedSpyOn(navigation, "redirect").mockImplementation(((url: string) => {
        redirectedUrl = url;
        throw new Error(`NEXT_REDIRECT: ${url}`);
      }) as unknown as typeof navigation.redirect);

      try {
        await CustomRulesSettingsPage({
          params: Promise.resolve({ slug: "acme-corp" }),
        });
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe(
        "/sign-in?callbackUrl=/dashboard/acme-corp/settings/security/rules"
      );
    });

    it("renders page with summary metrics for authorized maintainers", async () => {
      trackedSpyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "owner@example.com" },
        session: { id: "sess_1", userId: testUserId },
      });

      let selectCount = 0;
      trackedSpyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // org
          const chain: MockDbChain = {
            from: () => chain,
            leftJoin: () => chain,
            where: () => chain,
            orderBy: async () => [{ id: testOrgId, name: "Acme Corp", slug: "acme-corp" }] as any,
            limit: async () => [{ id: testOrgId, name: "Acme Corp", slug: "acme-corp" }],
          };
          return chain;
        } else if (selectCount === 2) {
          // membership
          const chain: MockDbChain = {
            from: () => chain,
            leftJoin: () => chain,
            where: () => chain,
            orderBy: async () => [{ role: "owner" }] as any,
            limit: async () => [{ role: "owner" }],
          };
          return chain;
        } else {
          // custom rules
          const chain: any = {
            from: () => chain,
            leftJoin: () => chain,
            where: () => chain,
            orderBy: () => Promise.resolve(mockCustomRules),
            limit: () => Promise.resolve(mockCustomRules),
          };
          return chain;
        }
      });

      let html = "";
      try {
        const pageComponent = await CustomRulesSettingsPage({
          params: Promise.resolve({ slug: "acme-corp" }),
        });
        html = renderToString(pageComponent);
      } catch (err: any) {
        expect(err.message).toBe("NO_ERROR");
      }

      expect(html).not.toMatch(/<main\b/);
      expect(html.match(/<h1\b/g)).toHaveLength(1);
      expect(html).toContain("Custom Policy Engine");
      expect(html).toContain("Total Rules");
      expect(html).toContain("Active Enforcement");
      expect(html).toContain("Ban MD5 Hashing");
    });
  });

  describe("Server Actions: Custom Rule CRUD", () => {
    it("rejects unauthorized create requests", async () => {
      trackedSpyOn(authApi, "getSession").mockResolvedValue(null);

      const res = await createCustomRule("acme-corp", {
        name: "Test Rule",
        description: "Test Desc",
        regexPattern: "test",
        fileGlob: "*",
        severity: "medium",
        isActive: true,
      });

      expect(res.ok).toBe(false);
      expect(res.error).toContain("Unauthorized");
    });

    it("rejects invalid regex patterns on creation", async () => {
      trackedSpyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "dev@example.com" },
        session: { id: "sess_1", userId: testUserId },
      });

      let selectCount = 0;
      trackedSpyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          const chain: MockDbChain = {
            from: () => chain,
            leftJoin: () => chain,
            where: () => chain,
            orderBy: async () => [{ id: testOrgId, slug: "acme-corp" }] as any,
            limit: async () => [{ id: testOrgId, slug: "acme-corp" }],
          };
          return chain;
        } else {
          const chain: MockDbChain = {
            from: () => chain,
            leftJoin: () => chain,
            where: () => chain,
            orderBy: async () => [{ role: "maintainer" }] as any,
            limit: async () => [{ role: "maintainer" }],
          };
          return chain;
        }
      });

      const res = await createCustomRule("acme-corp", {
        name: "Broken Regex Rule",
        description: "Test",
        regexPattern: "(+unclosed",
        fileGlob: "*",
        severity: "medium",
        isActive: true,
      });

      expect(res.ok).toBe(false);
      expect(res.error).toContain("Invalid regex");
    });

    it("rejects unauthorized update requests", async () => {
      trackedSpyOn(authApi, "getSession").mockResolvedValue(null);

      const res = await updateCustomRule("acme-corp", testRuleId, {
        name: "Updated Name",
        description: "Updated Desc",
        regexPattern: "test",
        fileGlob: "*",
        severity: "low",
        isActive: true,
      });

      expect(res.ok).toBe(false);
      expect(res.error).toContain("Unauthorized");
    });

    it("rejects unauthorized toggle requests", async () => {
      trackedSpyOn(authApi, "getSession").mockResolvedValue(null);

      const res = await toggleCustomRuleActive("acme-corp", testRuleId, false);
      expect(res.ok).toBe(false);
      expect(res.error).toContain("Unauthorized");
    });

    it("rejects unauthorized delete requests", async () => {
      trackedSpyOn(authApi, "getSession").mockResolvedValue(null);

      const res = await deleteCustomRule("acme-corp", testRuleId);
      expect(res.ok).toBe(false);
      expect(res.error).toContain("Unauthorized");
    });
  });
});
