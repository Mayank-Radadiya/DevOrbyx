import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import {
  GET as getGuardrailsList,
  POST as createGuardrailPost,
} from "../src/app/api/orgs/[orgId]/guardrails/route";
import {
  GET as getGuardrailItem,
  PATCH as updateGuardrailPatch,
  DELETE as deleteGuardrailDelete,
} from "../src/app/api/orgs/[orgId]/guardrails/[guardrailId]/route";
import { auth } from "../src/lib/auth";
import { client, db, orgMemberships, orgs, readClient, readDb, repos, users } from "@/db";
import { eq } from "drizzle-orm";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

function canRunLiveDbTest(): boolean {
  const { DATABASE_URL, DATABASE_READ_URL, TEST_DATABASE_URL, SKIP_LIVE_DB } = process.env;
  if (
    SKIP_LIVE_DB === "1" ||
    SKIP_LIVE_DB === "true" ||
    !TEST_DATABASE_URL ||
    DATABASE_URL !== TEST_DATABASE_URL ||
    (DATABASE_READ_URL && DATABASE_READ_URL !== TEST_DATABASE_URL)
  ) {
    return false;
  }

  const url = URL.parse(TEST_DATABASE_URL);
  if (
    !url ||
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" ||
    url.pathname !== "/devorbyx_test" ||
    url.search ||
    url.hash
  ) {
    return false;
  }

  // Routes use the application pools. Check their resolved targets as well as the opt-in URL.
  const port = Number(url.port || 5432);
  return [client, readClient].every(
    ({ options }) =>
      options.host.length === 1 &&
      options.host[0] === url.hostname &&
      options.port[0] === port &&
      options.database === "devorbyx_test"
  );
}

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testRepoId = "c1111111-1111-1111-1111-111111111111";
const testGuardrailId = "d1111111-1111-1111-1111-111111111111";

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
  id: "sess_guardrails_test_123",
  userId: testUserId,
  token: "valid_guardrails_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Guardrails-Tester/1.0",
};

function createSelectMock(userRole: string | null, customQueryHandler?: () => unknown) {
  return spyOn(db, "select").mockImplementation(((fields?: Record<string, unknown>) => {
    // If selecting role (RBAC query from getUserOrgRole)
    if (fields && fields.role) {
      return {
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve(userRole ? [{ orgId: testOrgId, role: userRole }] : []),
          }),
        }),
      };
    }
    if (customQueryHandler) {
      return customQueryHandler();
    }
    return {
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve([]),
          orderBy: () => Promise.resolve([]),
        }),
        leftJoin: () => ({
          where: () => ({
            orderBy: () => Promise.resolve([]),
            limit: () => Promise.resolve([]),
          }),
        }),
      }),
    };
  }) as unknown as typeof db.select);
}

describe("Guardrails CRUD API Routes (/api/orgs/[orgId]/guardrails)", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;
  let insertSpy: ReturnType<typeof spyOn>;
  let readSelectSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    insertSpy = spyOn(db, "insert").mockImplementation((() => ({
      values: () => ({
        returning: async () => [{ id: "mock_audit_id" }],
      }),
    })) as unknown as typeof db.insert);
    // Audit logging queries the read pool for SIEM destinations after each write.
    readSelectSpy = spyOn(readDb, "select").mockImplementation((() => ({
      from: () => ({ where: async () => [] }),
    })) as unknown as typeof readDb.select);
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
    insertSpy.mockRestore();
    readSelectSpy.mockRestore();
  });

  describe("GET /api/orgs/[orgId]/guardrails", () => {
    it("returns 401 Unauthorized when session is missing", async () => {
      getSessionSpy.mockResolvedValueOnce(null);

      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/guardrails`);
      const res = await getGuardrailsList(req, {
        params: Promise.resolve({ orgId: testOrgId }),
      });

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toContain("Unauthorized");
    });

    it("returns 403 Forbidden if user has no membership in organization", async () => {
      const selectSpy = createSelectMock(null);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/guardrails`);
        const res = await getGuardrailsList(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(403);
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("returns 200 OK with list of guardrails for viewers", async () => {
      const selectSpy = createSelectMock("viewer", () => ({
        from: () => ({
          leftJoin: () => ({
            where: () => ({
              orderBy: () =>
                Promise.resolve([
                  {
                    id: testGuardrailId,
                    orgId: testOrgId,
                    repoId: testRepoId,
                    name: "Enforce Conventional Commits",
                    description: "Commit messages must start with feat/fix/chore.",
                    severity: "warning",
                    isActive: true,
                    createdAt: new Date("2026-01-01"),
                    updatedAt: new Date("2026-01-01"),
                    repo: {
                      id: testRepoId,
                      fullName: "devorbyx/backend",
                      isActive: true,
                    },
                  },
                ]),
            }),
          }),
        }),
      }));

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/guardrails`);
        const res = await getGuardrailsList(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(200);
        const data = await res.json();
        expect(Array.isArray(data)).toBe(true);
        expect(data.length).toBe(1);
        expect(data[0].name).toBe("Enforce Conventional Commits");
        expect(data[0].repo?.fullName).toBe("devorbyx/backend");
      } finally {
        selectSpy.mockRestore();
      }
    });
  });

  describe("POST /api/orgs/[orgId]/guardrails", () => {
    it("returns 403 Forbidden for contributors (maintainer role required)", async () => {
      const selectSpy = createSelectMock("contributor");

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/guardrails`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: "Test Rule",
            description: "Some instructions",
            severity: "warning",
          }),
        });
        const res = await createGuardrailPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(403);
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("returns 400 Bad Request on invalid request body", async () => {
      const selectSpy = createSelectMock("maintainer");

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/guardrails`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: "",
            description: "",
            severity: "invalid-severity",
          }),
        });
        const res = await createGuardrailPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toBe("Validation failed");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("returns 404 when target repo_id does not exist in the org", async () => {
      const selectSpy = createSelectMock("maintainer", () => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([]),
          }),
        }),
      }));

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/guardrails`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: "Valid Rule",
            description: "Valid instruction for AI",
            severity: "strict",
            repo_id: testRepoId,
          }),
        });
        const res = await createGuardrailPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(404);
        const data = await res.json();
        expect(data.error).toContain("Target repository not found");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("creates a new global guardrail successfully with 201 Created", async () => {
      const selectSpy = createSelectMock("owner");

      insertSpy.mockImplementationOnce(() => ({
        values: () => ({
          returning: () =>
            Promise.resolve([
              {
                id: testGuardrailId,
                orgId: testOrgId,
                repoId: null,
                name: "Zero Direct DB Mutations",
                description: "Block all PRs modifying database tables directly.",
                severity: "strict",
                isActive: true,
                createdAt: new Date(),
                updatedAt: new Date(),
              },
            ]),
        }),
      }));

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/guardrails`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: "Zero Direct DB Mutations",
            description: "Block all PRs modifying database tables directly.",
            severity: "strict",
            repo_id: null,
          }),
        });
        const res = await createGuardrailPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(201);
        const data = await res.json();
        expect(data.id).toBe(testGuardrailId);
        expect(data.name).toBe("Zero Direct DB Mutations");
        expect(data.severity).toBe("strict");
        expect(data.repo).toBeNull();
      } finally {
        selectSpy.mockRestore();
      }
    });
  });

  describe("GET /api/orgs/[orgId]/guardrails/[guardrailId]", () => {
    it("returns 400 Bad Request on malformed guardrailId", async () => {
      const selectSpy = createSelectMock("viewer");

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/guardrails/invalid-uuid`
        );
        const res = await getGuardrailItem(req, {
          params: Promise.resolve({ orgId: testOrgId, guardrailId: "invalid-uuid" }),
        });

        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toContain("Invalid guardrail ID");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("returns 404 when guardrail is not found", async () => {
      const selectSpy = createSelectMock("viewer", () => ({
        from: () => ({
          leftJoin: () => ({
            where: () => ({
              limit: () => Promise.resolve([]),
            }),
          }),
          where: () => ({
            limit: () => Promise.resolve([]),
          }),
        }),
      }));

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/guardrails/${testGuardrailId}`
        );
        const res = await getGuardrailItem(req, {
          params: Promise.resolve({ orgId: testOrgId, guardrailId: testGuardrailId }),
        });

        expect(res.status).toBe(404);
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("returns 200 OK with single guardrail data", async () => {
      const selectSpy = createSelectMock("contributor", () => ({
        from: () => ({
          leftJoin: () => ({
            where: () => ({
              limit: () =>
                Promise.resolve([
                  {
                    id: testGuardrailId,
                    orgId: testOrgId,
                    repoId: testRepoId,
                    name: "Enforce Conventional Commits",
                    description: "Commit messages must follow feat/fix.",
                    severity: "warning",
                    isActive: true,
                    createdAt: new Date(),
                    updatedAt: new Date(),
                    repo: {
                      id: testRepoId,
                      fullName: "devorbyx/backend",
                      isActive: true,
                    },
                  },
                ]),
            }),
          }),
          where: () => ({
            limit: () =>
              Promise.resolve([
                {
                  id: testGuardrailId,
                  orgId: testOrgId,
                  repoId: testRepoId,
                  name: "Enforce Conventional Commits",
                  description: "Commit messages must follow feat/fix.",
                  severity: "warning",
                  isActive: true,
                  createdAt: new Date(),
                  updatedAt: new Date(),
                  repo: {
                    id: testRepoId,
                    fullName: "devorbyx/backend",
                    isActive: true,
                  },
                },
              ]),
          }),
        }),
      }));

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/guardrails/${testGuardrailId}`
        );
        const res = await getGuardrailItem(req, {
          params: Promise.resolve({ orgId: testOrgId, guardrailId: testGuardrailId }),
        });

        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.id).toBe(testGuardrailId);
        expect(data.name).toBe("Enforce Conventional Commits");
      } finally {
        selectSpy.mockRestore();
      }
    });
  });

  describe("PATCH /api/orgs/[orgId]/guardrails/[guardrailId]", () => {
    it("returns 403 Forbidden for viewers", async () => {
      const selectSpy = createSelectMock("viewer");

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/guardrails/${testGuardrailId}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ is_active: false }),
          }
        );
        const res = await updateGuardrailPatch(req, {
          params: Promise.resolve({ orgId: testOrgId, guardrailId: testGuardrailId }),
        });

        expect(res.status).toBe(403);
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("toggles active status successfully with 200 OK", async () => {
      const selectSpy = createSelectMock("maintainer", () => ({
        from: () => ({
          where: () => ({
            limit: () =>
              Promise.resolve([
                {
                  id: testGuardrailId,
                  orgId: testOrgId,
                  repoId: null,
                },
              ]),
          }),
        }),
      }));

      const updateSpy = spyOn(db, "update").mockImplementation((() => ({
        set: () => ({
          where: () => ({
            returning: () =>
              Promise.resolve([
                {
                  id: testGuardrailId,
                  orgId: testOrgId,
                  repoId: null,
                  name: "Enforce Conventional Commits",
                  description: "Updated description",
                  severity: "warning",
                  isActive: false,
                  createdAt: new Date(),
                  updatedAt: new Date(),
                },
              ]),
          }),
        }),
      })) as unknown as typeof db.update);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/guardrails/${testGuardrailId}`,
          {
            method: "PATCH",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ is_active: false }),
          }
        );
        const res = await updateGuardrailPatch(req, {
          params: Promise.resolve({ orgId: testOrgId, guardrailId: testGuardrailId }),
        });

        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.isActive).toBe(false);
      } finally {
        selectSpy.mockRestore();
        updateSpy.mockRestore();
      }
    });
  });

  describe("DELETE /api/orgs/[orgId]/guardrails/[guardrailId]", () => {
    it("returns 403 Forbidden for contributors", async () => {
      const selectSpy = createSelectMock("contributor");

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/guardrails/${testGuardrailId}`,
          {
            method: "DELETE",
          }
        );
        const res = await deleteGuardrailDelete(req, {
          params: Promise.resolve({ orgId: testOrgId, guardrailId: testGuardrailId }),
        });

        expect(res.status).toBe(403);
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("deletes guardrail successfully with 200 OK", async () => {
      const selectSpy = createSelectMock("maintainer", () => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ id: testGuardrailId }]),
          }),
        }),
      }));

      const deleteSpy = spyOn(db, "delete").mockImplementation((() => ({
        where: () => Promise.resolve(),
      })) as unknown as typeof db.delete);

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/guardrails/${testGuardrailId}`,
          {
            method: "DELETE",
          }
        );
        const res = await deleteGuardrailDelete(req, {
          params: Promise.resolve({ orgId: testOrgId, guardrailId: testGuardrailId }),
        });

        expect(res.status).toBe(200);
        const data = await res.json();
        expect(data.success).toBe(true);
        expect(data.message).toContain("deleted successfully");
      } finally {
        selectSpy.mockRestore();
        deleteSpy.mockRestore();
      }
    });
  });

  // ==============================================================================
  // 5. Live PostgreSQL Integration Tests: Isolation, Inheritance & Full CRUD
  // ==============================================================================

  describe("PostgreSQL Integration: Isolation, Inheritance & Tenant Security", () => {
    const liveIt = it.skipIf(!canRunLiveDbTest());

    liveIt("queries correctly across orgs and repo filters", async () => {
      insertSpy.mockRestore();

      const timestamp = Date.now();

      // Ensure test user exists in Postgres
      await db
        .insert(users)
        .values({
          id: testUserId,
          githubId: `gh_test_${timestamp}`,
          githubUsername: `test-user-${timestamp}`,
          email: `test_${timestamp}@devorbit.io`,
        })
        .onConflictDoNothing();

      // 1. Create Org A and Org B
      const [orgA] = await db
        .insert(orgs)
        .values({ name: "Org A", slug: `org-a-${timestamp}` })
        .returning();

      const [orgB] = await db
        .insert(orgs)
        .values({ name: "Org B", slug: `org-b-${timestamp}` })
        .returning();

      await db.insert(orgMemberships).values([
        { orgId: orgA.id, userId: testUserId, role: "maintainer" },
        { orgId: orgB.id, userId: testUserId, role: "maintainer" },
      ]);

      // 2. Add Repo 1 and Repo 2 in Org A
      const [repo1] = await db
        .insert(repos)
        .values({
          orgId: orgA.id,
          githubRepoId: `gh_repo_1_${timestamp}`,
          fullName: "org-a/repo-1",
          defaultBranch: "main",
        })
        .returning();

      const [repo2] = await db
        .insert(repos)
        .values({
          orgId: orgA.id,
          githubRepoId: `gh_repo_2_${timestamp}`,
          fullName: "org-a/repo-2",
          defaultBranch: "main",
        })
        .returning();

      // 3. Add a global guardrail to Org A
      const createGlobalReq = new NextRequest(
        `http://localhost:3000/api/orgs/${orgA.id}/guardrails`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: "Org A Global Security Standard",
            description: "No plaintext credentials in any repository.",
            severity: "strict",
          }),
        }
      );
      const createGlobalRes = await createGuardrailPost(createGlobalReq, {
        params: Promise.resolve({ orgId: orgA.id }),
      });
      expect(createGlobalRes.status).toBe(201);
      const globalGuardrail = await createGlobalRes.json();
      expect(globalGuardrail.orgId).toBe(orgA.id);
      expect(globalGuardrail.repoId).toBeNull();

      // 4. Add a repo-specific guardrail to Repo 1 in Org A
      const createRepo1Req = new NextRequest(
        `http://localhost:3000/api/orgs/${orgA.id}/guardrails`,
        {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: "Repo 1 Specific Rule",
            description: "Enforce strict TypeScript checks in repo-1.",
            severity: "warning",
            repo_id: repo1.id,
          }),
        }
      );
      const createRepo1Res = await createGuardrailPost(createRepo1Req, {
        params: Promise.resolve({ orgId: orgA.id }),
      });
      expect(createRepo1Res.status).toBe(201);
      const repo1Guardrail = await createRepo1Res.json();
      expect(repo1Guardrail.repoId).toBe(repo1.id);

      // 5. Query the GET endpoint for Org A / Repo 1; assert 2 rules are returned (Global + Repo 1)
      const getOrgARepo1Req = new NextRequest(
        `http://localhost:3000/api/orgs/${orgA.id}/guardrails?repoId=${repo1.id}`
      );
      const getOrgARepo1Res = await getGuardrailsList(getOrgARepo1Req, {
        params: Promise.resolve({ orgId: orgA.id }),
      });
      expect(getOrgARepo1Res.status).toBe(200);
      const orgARepo1Rules = await getOrgARepo1Res.json();
      expect(Array.isArray(orgARepo1Rules)).toBe(true);
      expect(orgARepo1Rules.length).toBe(2);

      // 6. Query Org A / Repo 2; assert 1 rule is returned (Global only)
      const getOrgARepo2Req = new NextRequest(
        `http://localhost:3000/api/orgs/${orgA.id}/guardrails?repoId=${repo2.id}`
      );
      const getOrgARepo2Res = await getGuardrailsList(getOrgARepo2Req, {
        params: Promise.resolve({ orgId: orgA.id }),
      });
      expect(getOrgARepo2Res.status).toBe(200);
      const orgARepo2Rules = await getOrgARepo2Res.json();
      expect(Array.isArray(orgARepo2Rules)).toBe(true);
      expect(orgARepo2Rules.length).toBe(1);
      expect(orgARepo2Rules[0].id).toBe(globalGuardrail.id);

      // 7. Query Org B; assert 0 rules are returned
      const getOrgBReq = new NextRequest(`http://localhost:3000/api/orgs/${orgB.id}/guardrails`);
      const getOrgBRes = await getGuardrailsList(getOrgBReq, {
        params: Promise.resolve({ orgId: orgB.id }),
      });
      expect(getOrgBRes.status).toBe(200);
      const orgBRules = await getOrgBRes.json();
      expect(Array.isArray(orgBRules)).toBe(true);
      expect(orgBRules.length).toBe(0);

      // 8. Cleanup
      await db.delete(orgs).where(eq(orgs.id, orgA.id));
      await db.delete(orgs).where(eq(orgs.id, orgB.id));
    });
  });
});
