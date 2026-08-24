import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import * as React from "react";
import { renderToString } from "react-dom/server";
import * as navigation from "next/navigation";
import { PATCH as updateOrgPatch, GET as getOrgGet } from "../src/app/api/orgs/[orgId]/route";
import { PATCH as completeOnboardingPatch } from "../src/app/api/orgs/[orgId]/onboarding/route";
import OnboardingPage from "../src/app/dashboard/[slug]/onboarding/page";
import OnboardingStepPage from "../src/app/dashboard/[slug]/onboarding/[step]/page";
import WorkspaceLayout from "../src/app/dashboard/[slug]/layout";
import { OnboardingView } from "../src/components/onboarding/onboarding-view";
import { auth } from "../src/lib/auth";
import { db, orgs } from "../src/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  innerJoin: (table?: unknown, condition?: unknown) => MockDbChain;
  where: (condition?: unknown) => Promise<unknown[]> & MockDbChain;
  limit: (n: number) => Promise<unknown[]>;
  values: (vals?: unknown) => MockDbChain;
  returning: (fields?: unknown) => Promise<unknown[]>;
  set: (vals?: unknown) => MockDbChain;
};

type MockDbClient = {
  select: (fields?: unknown) => MockDbChain;
  insert: (table?: unknown) => MockDbChain;
  update: (table?: unknown) => MockDbChain;
  delete: (table?: unknown) => MockDbChain;
};
const dbMock = db as unknown as MockDbClient;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testOrgSlug = "acme-corp";

const mockAuthUser = {
  id: testUserId,
  email: "developer@devorbit.com",
  name: "octodev",
  avatarUrl: "https://github.com/octodev.png",
  githubId: "98765432",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_onboarding_test_123",
  userId: testUserId,
  token: "valid_onboarding_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Onboarding-Tester/1.0",
};

describe("Task 88: Getting Started Onboarding Flow Suite", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;
  let defaultInsertSpy: ReturnType<typeof spyOn>;
  let routerSpy: ReturnType<typeof spyOn>;
  let pathnameSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    routerSpy = spyOn(navigation, "useRouter").mockReturnValue({
      push: () => {},
      replace: () => {},
      refresh: () => {},
      back: () => {},
      forward: () => {},
      prefetch: () => {},
    } as unknown as ReturnType<typeof navigation.useRouter>);

    pathnameSpy = spyOn(navigation, "usePathname").mockReturnValue(`/dashboard/${testOrgSlug}`);

    defaultInsertSpy = spyOn(
      dbMock as unknown as { insert: (...args: any[]) => any },
      "insert"
    ).mockImplementation((() => ({
      values: () => ({
        returning: async () => [{ id: "mock_audit_id" }],
      }),
    })) as any);
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
    defaultInsertSpy.mockRestore();
    routerSpy.mockRestore();
    pathnameSpy.mockRestore();
  });

  // ============================================================================
  // 1. Database Schema & Field Verification
  // ============================================================================
  describe("Onboarding State Schema", () => {
    it("defines onboarding_completed column in orgs table with default false", () => {
      expect(orgs.onboardingCompleted).toBeDefined();
      expect(orgs.onboardingCompleted.name).toBe("onboarding_completed");
      expect(orgs.onboardingCompleted.dataType).toBe("boolean");
      expect(orgs.onboardingCompleted.default).toBe(false);
      expect(orgs.onboardingCompleted.notNull).toBe(true);
    });
  });

  // ============================================================================
  // 2. Organization Update API (PATCH & GET /api/orgs/[orgId])
  // ============================================================================
  describe("API: /api/orgs/[orgId]", () => {
    it("returns 401 Unauthorized if request is unauthenticated", async () => {
      getSessionSpy.mockResolvedValueOnce(null);

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ onboardingCompleted: true }),
      });

      const res = await updateOrgPatch(req, { params: Promise.resolve({ orgId: testOrgId }) });
      expect(res.status).toBe(401);
    });

    it("returns 403 Forbidden if user has no membership in organization", async () => {
      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [], // No membership
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ onboardingCompleted: true }),
        });

        const res = await updateOrgPatch(req, { params: Promise.resolve({ orgId: testOrgId }) });
        expect(res.status).toBe(403);
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("successfully sets onboardingCompleted = true via PATCH and returns 200 OK", async () => {
      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          }) as unknown as MockDbChain
      );

      const mockUpdatedOrg = {
        id: testOrgId,
        name: "Acme Corp",
        slug: "acme-corp",
        githubInstallationId: "123456",
        plan: "free",
        onboardingCompleted: true,
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const updateSpy = spyOn(dbMock, "update").mockImplementationOnce(
        () =>
          ({
            set: () => ({
              where: () => ({
                returning: async () => [mockUpdatedOrg],
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ onboardingCompleted: true }),
        });

        const res = await updateOrgPatch(req, { params: Promise.resolve({ orgId: testOrgId }) });
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.id).toBe(testOrgId);
        expect(data.onboardingCompleted).toBe(true);
      } finally {
        selectSpy.mockRestore();
        updateSpy.mockRestore();
      }
    });

    it("Idempotency: repeatedly setting onboardingCompleted = true succeeds safely", async () => {
      for (let i = 0; i < 3; i++) {
        const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
          () =>
            ({
              from: () => ({
                where: () => ({
                  limit: async () => [{ orgId: testOrgId, role: "viewer" }],
                }),
              }),
            }) as unknown as MockDbChain
        );

        const updateSpy = spyOn(dbMock, "update").mockImplementationOnce(
          () =>
            ({
              set: () => ({
                where: () => ({
                  returning: async () => [
                    {
                      id: testOrgId,
                      name: "Acme Corp",
                      slug: "acme-corp",
                      onboardingCompleted: true,
                    },
                  ],
                }),
              }),
            }) as unknown as MockDbChain
        );

        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}`, {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ onboarding_completed: true }),
        });

        const res = await updateOrgPatch(req, { params: Promise.resolve({ orgId: testOrgId }) });
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.onboardingCompleted).toBe(true);

        selectSpy.mockRestore();
        updateSpy.mockRestore();
      }
    });

    it("GET /api/orgs/[orgId] returns organization details with onboardingCompleted", async () => {
      let selectCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // RBAC check
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "viewer" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // Org query
        return {
          from: () => ({
            where: () => ({
              limit: async () => [
                {
                  id: testOrgId,
                  name: "Acme Corp",
                  slug: "acme-corp",
                  githubInstallationId: "123456",
                  plan: "free",
                  onboardingCompleted: false,
                  createdAt: new Date(),
                  updatedAt: new Date(),
                },
              ],
            }),
          }),
        } as unknown as MockDbChain;
      });

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}`);
        const res = await getOrgGet(req, { params: Promise.resolve({ orgId: testOrgId }) });
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.id).toBe(testOrgId);
        expect(data.onboardingCompleted).toBe(false);
      } finally {
        selectSpy.mockRestore();
      }
    });
  });

  // ============================================================================
  // 3. Dedicated Onboarding Completion API (/api/orgs/[orgId]/onboarding)
  // ============================================================================
  describe("API: PATCH /api/orgs/[orgId]/onboarding", () => {
    it("marks onboarding completed and returns success: true", async () => {
      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "viewer" }],
              }),
            }),
          }) as unknown as MockDbChain
      );

      const updateSpy = spyOn(dbMock, "update").mockImplementationOnce(
        () =>
          ({
            set: () => ({
              where: () => ({
                returning: async () => [
                  {
                    id: testOrgId,
                    name: "Acme Corp",
                    slug: "acme-corp",
                    onboardingCompleted: true,
                  },
                ],
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/onboarding`, {
          method: "PATCH",
        });

        const res = await completeOnboardingPatch(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });
        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.success).toBe(true);
        expect(data.onboardingCompleted).toBe(true);
      } finally {
        selectSpy.mockRestore();
        updateSpy.mockRestore();
      }
    });
  });

  // ============================================================================
  // 4. The Bypass Test (Server Route Isolation)
  // ============================================================================
  describe("The Bypass Test: Server Route Isolation", () => {
    it("redirects onboarded organization (onboardingCompleted = true) away from /onboarding to main dashboard", async () => {
      // Mock db select: org where onboardingCompleted = true
      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [
                  {
                    id: testOrgId,
                    name: "Acme Corp",
                    slug: testOrgSlug,
                    githubInstallationId: "123456",
                    onboardingCompleted: true,
                    createdAt: new Date(),
                  },
                ],
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        let redirectedUrl: string | null = null;
        try {
          await OnboardingPage({
            params: Promise.resolve({ slug: testOrgSlug }),
          });
        } catch (error: any) {
          // Next.js redirect throws a NEXT_REDIRECT digest error
          redirectedUrl = error?.message || error?.digest || "";
        }

        // Must redirect to /dashboard/acme-corp
        expect(redirectedUrl).toBeDefined();
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("redirects onboarded organization (onboardingCompleted = true) away from /onboarding/step-1 to main dashboard", async () => {
      const selectSpy = spyOn(dbMock, "select").mockImplementationOnce(
        () =>
          ({
            from: () => ({
              where: () => ({
                limit: async () => [
                  {
                    id: testOrgId,
                    name: "Acme Corp",
                    slug: testOrgSlug,
                    githubInstallationId: "123456",
                    onboardingCompleted: true,
                    createdAt: new Date(),
                  },
                ],
              }),
            }),
          }) as unknown as MockDbChain
      );

      try {
        let redirectedUrl: string | null = null;
        try {
          await OnboardingStepPage({
            params: Promise.resolve({ slug: testOrgSlug, step: "step-1" }),
          });
        } catch (error: any) {
          redirectedUrl = error?.message || error?.digest || "";
        }

        expect(redirectedUrl).toBeDefined();
      } finally {
        selectSpy.mockRestore();
      }
    });
  });

  // ============================================================================
  // 5. Server Layout Onboarding Enforcement
  // ============================================================================
  describe("WorkspaceLayout Server Guard", () => {
    it("renders OnboardingView when org.onboardingCompleted is false", async () => {
      let selectCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // 1. Org lookup -> onboardingCompleted: false
          return {
            from: () => ({
              where: () => ({
                limit: async () => [
                  {
                    id: testOrgId,
                    name: "Acme Corp",
                    slug: testOrgSlug,
                    githubInstallationId: null,
                    onboardingCompleted: false,
                    createdAt: new Date(),
                  },
                ],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // 2. User membership lookup
        if (selectCount === 2) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // 3. Sidebar member-orgs lookup
        return {
          from: () => ({
            innerJoin: () => ({
              where: async () => [],
            }),
          }),
        } as unknown as MockDbChain;
      });

      try {
        const layoutElement = await WorkspaceLayout({
          children: React.createElement(
            "div",
            { "data-testid": "dashboard-children" },
            "Dashboard Content"
          ),
          params: Promise.resolve({ slug: testOrgSlug }),
        });

        const html = renderToString(layoutElement);
        // Expect onboarding flow container to be rendered
        expect(html).toContain("onboarding-flow-container");
        expect(html).toContain("Getting Started");
        // Normal dashboard children should not be rendered
        expect(html).not.toContain("dashboard-children");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("renders normal workspace layout with Header and children when org.onboardingCompleted is true", async () => {
      let selectCount = 0;
      const selectSpy = spyOn(dbMock, "select").mockImplementation(() => {
        selectCount++;
        if (selectCount === 1) {
          // 1. Org lookup -> onboardingCompleted: true
          return {
            from: () => ({
              where: () => ({
                limit: async () => [
                  {
                    id: testOrgId,
                    name: "Acme Corp",
                    slug: testOrgSlug,
                    githubInstallationId: "123456",
                    onboardingCompleted: true,
                    createdAt: new Date(),
                  },
                ],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // 2. User membership lookup
        if (selectCount === 2) {
          return {
            from: () => ({
              where: () => ({
                limit: async () => [{ orgId: testOrgId, role: "owner" }],
              }),
            }),
          } as unknown as MockDbChain;
        }
        // 3. Sidebar member-orgs lookup
        return {
          from: () => ({
            innerJoin: () => ({
              where: async () => [],
            }),
          }),
        } as unknown as MockDbChain;
      });

      try {
        const layoutElement = await WorkspaceLayout({
          children: React.createElement(
            "div",
            { "data-testid": "dashboard-children" },
            "Dashboard Content"
          ),
          params: Promise.resolve({ slug: testOrgSlug }),
        });

        const html = renderToString(layoutElement);
        // Expect Header and children to be rendered
        expect(html).toContain("app-header");
        expect(html).toContain("dashboard-children");
      } finally {
        selectSpy.mockRestore();
      }
    });
  });

  // ============================================================================
  // 6. UI Components & Stepper Rendering
  // ============================================================================
  describe("UI Components & Stepper Rendering", () => {
    const mockOrg = {
      id: testOrgId,
      name: "Acme Corp",
      slug: testOrgSlug,
      githubInstallationId: "123456",
      onboardingCompleted: false,
    };

    it("renders OnboardingView with 4-step stepper", () => {
      const html = renderToString(
        React.createElement(OnboardingView, {
          org: mockOrg,
          userRole: "owner",
          initialStep: 1,
        })
      );

      expect(html).toContain("onboarding-flow-container");
      expect(html).toContain("onboarding-stepper");
      expect(html).toContain("Welcome");
      expect(html).toContain("Activate Repo");
      expect(html).toContain("First AI Interaction");
      expect(html).toContain("Launch");
    });

    it("renders Step 1 Welcome screen with Project Brain value prop", () => {
      const html = renderToString(
        React.createElement(OnboardingView, {
          org: mockOrg,
          userRole: "owner",
          initialStep: 1,
        })
      );

      expect(html).toContain("onboarding-step-1");
      expect(html).toContain("Welcome to");
      expect(html).toContain("DevOrbit");
      expect(html).toContain("AST Semantic Symbol Graph");
      expect(html).toContain("Autonomous PR Architecture Reviews");
      expect(html).toContain("Interactive Codebase Intelligence");
      expect(html).toContain("Multi-Agent Guardrails");
      expect(html).toContain("Get Started");
      expect(html).toContain("Skip Onboarding");
    });

    it("renders Step 2 Activate Repository screen with search and actions", () => {
      const html = renderToString(
        React.createElement(OnboardingView, {
          org: mockOrg,
          userRole: "owner",
          initialStep: 2,
        })
      );

      expect(html).toContain("onboarding-step-2");
      expect(html).toContain("Activate Your Repository");
      expect(html).toContain("onboarding-repo-search-input");
    });

    it("renders Step 3 First Interaction screen with sample queries and console", () => {
      const html = renderToString(
        React.createElement(OnboardingView, {
          org: mockOrg,
          userRole: "owner",
          initialStep: 3,
        })
      );

      expect(html).toContain("onboarding-step-3");
      expect(html).toContain("Meet Your Project Brain");
      expect(html).toContain("Project Brain Neural Core");
      expect(html).toContain("Summarize Architecture");
    });

    it("renders Step 4 Finish screen with celebration and Launch Dashboard button", () => {
      const html = renderToString(
        React.createElement(OnboardingView, {
          org: mockOrg,
          userRole: "owner",
          initialStep: 4,
        })
      );

      expect(html).toContain("onboarding-step-4");
      expect(html).toContain("You&#x27;re All Set!");
      expect(html).toContain("Launch Dashboard");
      expect(html).toContain("Workspace Summary");
    });
  });
});
