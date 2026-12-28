import { describe, expect, it, spyOn, afterEach } from "bun:test";
import * as navigation from "next/navigation";
import * as React from "react";
import { renderToString } from "react-dom/server";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import GuardrailsSettingsPage, {
  generateMetadata,
} from "../src/app/dashboard/[slug]/settings/guardrails/page";
import { GuardrailCard } from "../src/components/guardrails/guardrail-card";
import { GuardrailDialog } from "../src/components/guardrails/guardrail-dialog";
import { GuardrailsManagementView } from "../src/components/guardrails/guardrails-management-view";
import type { GuardrailWithRepo } from "../src/lib/validations/guardrail";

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
const testRepo1Id = "r1111111-1111-1111-1111-111111111111";
const testRepo2Id = "r2222222-2222-2222-2222-222222222222";

const mockRepos = [
  { id: testRepo1Id, fullName: "devorbyx/core", defaultBranch: "main", isActive: true },
  { id: testRepo2Id, fullName: "devorbyx/frontend", defaultBranch: "main", isActive: true },
];

const mockGuardrails: GuardrailWithRepo[] = [
  {
    id: "g-1",
    orgId: testOrgId,
    repoId: null,
    name: "Enforce Conventional Commits",
    description: "Commit messages must follow conventional format (feat, fix, chore, docs).",
    severity: "warning",
    isActive: true,
    createdAt: new Date("2026-01-01"),
    updatedAt: new Date("2026-01-01"),
    repo: null,
  },
  {
    id: "g-2",
    orgId: testOrgId,
    repoId: testRepo1Id,
    name: "Zero Direct DB Mutations",
    description: "Never execute direct schema mutations without reversible .down.sql scripts.",
    severity: "strict",
    isActive: true,
    createdAt: new Date("2026-01-02"),
    updatedAt: new Date("2026-01-02"),
    repo: {
      id: testRepo1Id,
      fullName: "devorbyx/core",
      isActive: true,
    },
  },
  {
    id: "g-3",
    orgId: testOrgId,
    repoId: testRepo2Id,
    name: "Public API Documentation",
    description: "Remind contributors to update swagger or docs on API contract changes.",
    severity: "info",
    isActive: false,
    createdAt: new Date("2026-01-03"),
    updatedAt: new Date("2026-01-03"),
    repo: {
      id: testRepo2Id,
      fullName: "devorbyx/frontend",
      isActive: false, // Disconnected / inactive repository
    },
  },
];

describe("Task 61: Custom Guardrails UI Management Page", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("Server-Side Guardrails Settings Page (/dashboard/[slug]/settings/guardrails)", () => {
    it("generates correct dynamic metadata for custom guardrails settings", async () => {
      const metadata = await generateMetadata({
        params: Promise.resolve({ slug: "acme-corp" }),
      });

      expect(metadata.title).toBe("Custom Guardrails | acme-corp | DevOrbyx");
      expect(metadata.description).toContain("acme-corp");
    });

    it("redirects unauthenticated users to /sign-in with callbackUrl", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
      activeSpies.push(authSpy);

      let redirectedUrl = "";
      const navSpy = spyOn(navigation, "redirect").mockImplementation(((url: string) => {
        redirectedUrl = url;
        throw new Error(`NEXT_REDIRECT: ${url}`);
      }) as unknown as typeof navigation.redirect);
      activeSpies.push(navSpy);

      try {
        await GuardrailsSettingsPage({
          params: Promise.resolve({ slug: "acme-corp" }),
        });
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe("/sign-in?callbackUrl=/dashboard/acme-corp/settings/guardrails");
    });

    it("redirects users without org membership back to /dashboard", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "user@example.com" },
        session: { id: "sess_1", userId: testUserId },
      });
      activeSpies.push(authSpy);

      let selectCallCount = 0;
      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCallCount++;
        if (selectCallCount === 1) {
          // org query
          const chain: MockDbChain = {
            from: () => chain,
            leftJoin: () => chain,
            where: () => chain,
            orderBy: () => Promise.resolve([]),
            limit: async () => [{ id: testOrgId, name: "Acme Corp", slug: "acme-corp" }],
          };
          return chain;
        } else {
          // membership query -> empty
          const chain: MockDbChain = {
            from: () => chain,
            leftJoin: () => chain,
            where: () => chain,
            orderBy: () => Promise.resolve([]),
            limit: async () => [],
          };
          return chain;
        }
      });
      activeSpies.push(dbSpy);

      let redirectedUrl = "";
      const navSpy = spyOn(navigation, "redirect").mockImplementation(((url: string) => {
        redirectedUrl = url;
        throw new Error(`NEXT_REDIRECT: ${url}`);
      }) as unknown as typeof navigation.redirect);
      activeSpies.push(navSpy);

      try {
        await GuardrailsSettingsPage({
          params: Promise.resolve({ slug: "acme-corp" }),
        });
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_REDIRECT");
      }

      expect(redirectedUrl).toBe("/dashboard");
    });

    it("calls notFound() if organization does not exist", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "user@example.com" },
        session: { id: "sess_1", userId: testUserId },
      });
      activeSpies.push(authSpy);

      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        const chain: MockDbChain = {
          from: () => chain,
          leftJoin: () => chain,
          where: () => chain,
          orderBy: () => Promise.resolve([]),
          limit: async () => [], // Org not found
        };
        return chain;
      });
      activeSpies.push(dbSpy);

      let notFoundTriggered = false;
      const notFoundSpy = spyOn(navigation, "notFound").mockImplementation((() => {
        notFoundTriggered = true;
        throw new Error("NEXT_NOT_FOUND");
      }) as unknown as typeof navigation.notFound);
      activeSpies.push(notFoundSpy);

      try {
        await GuardrailsSettingsPage({
          params: Promise.resolve({ slug: "non-existent-org" }),
        });
      } catch (err: unknown) {
        const error = err as Error;
        expect(error.message).toContain("NEXT_NOT_FOUND");
      }

      expect(notFoundTriggered).toBe(true);
    });

    it("renders page with breadcrumbs, heading, and initial guardrails for valid members", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "user@example.com" },
        session: { id: "sess_1", userId: testUserId },
      });
      activeSpies.push(authSpy);

      let selectCallCount = 0;
      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCallCount++;
        if (selectCallCount === 1) {
          // org
          const chain: MockDbChain = {
            from: () => chain,
            leftJoin: () => chain,
            where: () => chain,
            orderBy: () => Promise.resolve([]),
            limit: async () => [{ id: testOrgId, name: "Acme Corp", slug: "acme-corp" }],
          };
          return chain;
        } else if (selectCallCount === 2) {
          // membership
          const chain: MockDbChain = {
            from: () => chain,
            leftJoin: () => chain,
            where: () => chain,
            orderBy: () => Promise.resolve([]),
            limit: async () => [{ role: "maintainer" }],
          };
          return chain;
        } else if (selectCallCount === 3) {
          // repos
          const chain: MockDbChain = {
            from: () => chain,
            leftJoin: () => chain,
            where: () => chain,
            orderBy: async () => mockRepos,
            limit: async () => mockRepos,
          };
          return chain;
        } else {
          // guardrails query
          const chain: MockDbChain = {
            from: () => chain,
            leftJoin: () => chain,
            where: () => chain,
            orderBy: async () => mockGuardrails,
            limit: async () => mockGuardrails,
          };
          return chain;
        }
      });
      activeSpies.push(dbSpy);

      const pageComponent = await GuardrailsSettingsPage({
        params: Promise.resolve({ slug: "acme-corp" }),
      });

      const html = renderToString(pageComponent);

      expect(html).not.toMatch(/<main[ >]/);
      expect(html.match(/<h1[ >]/g)).toHaveLength(1);
      expect(html).toContain(">Custom AI Guardrails</h1>");
      expect(html).toContain('aria-label="Search rules or AI instructions"');
      expect(html).toContain('aria-label="Filter by severity"');
      expect(html).toContain('aria-label="Filter by repository scope"');
      expect(html).toContain('aria-pressed="true"');
      expect(html).toContain("focus-visible:ring-ring");
      expect(html).toContain("acme-corp");
      expect(html).toContain("Enforce Conventional Commits");
      expect(html).toContain("Zero Direct DB Mutations");
      expect(html).toContain("devorbyx/core");
    });
  });

  describe("GuardrailCard UI Component", () => {
    it("renders rule title, AI instruction, and severity badges accurately", () => {
      const htmlWarning = renderToString(
        React.createElement(GuardrailCard, {
          guardrail: mockGuardrails[0],
          orgId: testOrgId,
          currentUserRole: "maintainer",
          onEdit: () => {},
          onDelete: () => {},
        })
      );
      expect(htmlWarning).toContain("Enforce Conventional Commits");
      expect(htmlWarning).toContain("Global (All Repos)");
      expect(htmlWarning).toContain("Warning");
      expect(htmlWarning).toContain("border-warning bg-surface text-warning");
      expect(htmlWarning).toContain('role="switch"');
      expect(htmlWarning).toContain(
        'aria-label="Toggle active state for Enforce Conventional Commits"'
      );
      expect(htmlWarning).toContain("Commit messages must follow conventional format");

      const htmlStrict = renderToString(
        React.createElement(GuardrailCard, {
          guardrail: mockGuardrails[1],
          orgId: testOrgId,
          currentUserRole: "maintainer",
          onEdit: () => {},
          onDelete: () => {},
        })
      );
      expect(htmlStrict).toContain("Zero Direct DB Mutations");
      expect(htmlStrict).toContain("Strict (Blocker)");
      expect(htmlStrict).toContain("devorbyx/core");
    });

    it("renders disconnected warning badge when repo is deactivated", () => {
      const htmlDisconnected = renderToString(
        React.createElement(GuardrailCard, {
          guardrail: mockGuardrails[2],
          orgId: testOrgId,
          currentUserRole: "maintainer",
          onEdit: () => {},
          onDelete: () => {},
        })
      );
      expect(htmlDisconnected).toContain("Disconnected Repo");
      expect(htmlDisconnected).toContain("Info");
      expect(htmlDisconnected).toContain("Disabled");
    });

    it("renders management controls (Edit & Delete) for owners and maintainers", () => {
      const html = renderToString(
        React.createElement(GuardrailCard, {
          guardrail: mockGuardrails[0],
          orgId: testOrgId,
          currentUserRole: "owner",
          onEdit: () => {},
          onDelete: () => {},
        })
      );
      expect(html).toContain("Edit");
      expect(html).toContain("Delete");
    });

    it("hides management controls (Edit & Delete) for contributors and viewers", () => {
      const htmlContributor = renderToString(
        React.createElement(GuardrailCard, {
          guardrail: mockGuardrails[0],
          orgId: testOrgId,
          currentUserRole: "contributor",
          onEdit: () => {},
          onDelete: () => {},
        })
      );
      expect(htmlContributor).not.toContain("Edit");
      expect(htmlContributor).not.toContain("Delete");

      const htmlViewer = renderToString(
        React.createElement(GuardrailCard, {
          guardrail: mockGuardrails[0],
          orgId: testOrgId,
          currentUserRole: "viewer",
          onEdit: () => {},
          onDelete: () => {},
        })
      );
      expect(htmlViewer).not.toContain("Edit");
      expect(htmlViewer).not.toContain("Delete");
    });
  });

  describe("GuardrailsManagementView Component & Onboarding Empty State", () => {
    it("renders empty state with quick-start templates when list is empty", () => {
      const html = renderToString(
        React.createElement(GuardrailsManagementView, {
          orgId: testOrgId,
          orgSlug: "acme-corp",
          currentUserRole: "maintainer",
          initialGuardrails: [],
          repos: mockRepos,
        })
      );

      expect(html).toContain('data-slot="empty-state"');
      expect(html).toContain("No Custom Guardrails Configured");
      expect(html).toContain("Create Your First Guardrail");
      expect(html).toContain("Quick-Start Example Templates");
      expect(html).toContain("Enforce Conventional Commits");
      expect(html).toContain("Require Unit Tests for API Endpoints");
      expect(html).toContain("Zero Direct Database Mutations in Migrations");
    });

    it("hides create CTA in empty state for viewers", () => {
      const html = renderToString(
        React.createElement(GuardrailsManagementView, {
          orgId: testOrgId,
          orgSlug: "acme-corp",
          currentUserRole: "viewer",
          initialGuardrails: [],
          repos: mockRepos,
        })
      );

      expect(html).toContain("No Custom Guardrails Configured");
      expect(html).not.toContain("Create Your First Guardrail");
      expect(html).not.toContain("Use this template");
    });

    it("renders metrics bar and all guardrail cards when guardrails are configured", () => {
      const html = renderToString(
        React.createElement(GuardrailsManagementView, {
          orgId: testOrgId,
          orgSlug: "acme-corp",
          currentUserRole: "maintainer",
          initialGuardrails: mockGuardrails,
          repos: mockRepos,
        })
      );

      expect(html).toContain("Configured Rules");
      expect(html).toContain("Active &amp; Enforcing");
      expect(html).toContain("Strict Blockers");
      expect(html).toContain("Enforce Conventional Commits");
      expect(html).toContain("Zero Direct DB Mutations");
      expect(html).toContain("Public API Documentation");
    });

    it("renders Create Guardrail action button for maintainers and hides for contributors", () => {
      const htmlMaintainer = renderToString(
        React.createElement(GuardrailsManagementView, {
          orgId: testOrgId,
          orgSlug: "acme-corp",
          currentUserRole: "maintainer",
          initialGuardrails: mockGuardrails,
          repos: mockRepos,
        })
      );
      expect(htmlMaintainer).toContain("Create Guardrail");

      const htmlContributor = renderToString(
        React.createElement(GuardrailsManagementView, {
          orgId: testOrgId,
          orgSlug: "acme-corp",
          currentUserRole: "contributor",
          initialGuardrails: mockGuardrails,
          repos: mockRepos,
        })
      );
      expect(htmlContributor).not.toContain("Create Guardrail");
    });
  });

  describe("GuardrailDialog Modal Form Component", () => {
    it("renders Create Guardrail trigger button for maintainers and owners", () => {
      const htmlMaintainer = renderToString(
        React.createElement(GuardrailDialog, {
          orgId: testOrgId,
          currentUserRole: "maintainer",
          repos: mockRepos,
        })
      );
      expect(htmlMaintainer).toContain("Create Guardrail");

      const htmlOwner = renderToString(
        React.createElement(GuardrailDialog, {
          orgId: testOrgId,
          currentUserRole: "owner",
          repos: mockRepos,
        })
      );
      expect(htmlOwner).toContain("Create Guardrail");
    });

    it("hides trigger button for contributors and viewers", () => {
      const htmlContributor = renderToString(
        React.createElement(GuardrailDialog, {
          orgId: testOrgId,
          currentUserRole: "contributor",
          repos: mockRepos,
        })
      );
      expect(htmlContributor).toBe("");

      const htmlViewer = renderToString(
        React.createElement(GuardrailDialog, {
          orgId: testOrgId,
          currentUserRole: "viewer",
          repos: mockRepos,
        })
      );
      expect(htmlViewer).toBe("");
    });

    it("renders custom trigger element when provided", () => {
      const customTrigger = React.createElement(
        "button",
        { "data-testid": "custom-trigger-btn" },
        "Open Modal"
      );
      const html = renderToString(
        React.createElement(GuardrailDialog, {
          orgId: testOrgId,
          currentUserRole: "maintainer",
          repos: mockRepos,
          trigger: customTrigger,
        })
      );
      expect(html).toContain("Open Modal");
      expect(html).toContain("custom-trigger-btn");
    });
  });
});
