import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST as approveRunPost } from "../src/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/approve/route";
import { POST as createGuardrailPost } from "../src/app/api/orgs/[orgId]/guardrails/route";
import { auth } from "../src/lib/auth";
import { db } from "@/db";
import { mockUnavailableTemporal } from "./setup/unavailable-temporal";

mockUnavailableTemporal();

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testRepoId = "c1111111-1111-1111-1111-111111111111";
const testRunId = "d1111111-1111-1111-1111-111111111111";

const mockUser = {
  id: testUserId,
  email: "developer@devorbit.com",
  name: "testdev",
};

const mockSession = {
  id: "sess_rbac_test",
  userId: testUserId,
  expiresAt: new Date(Date.now() + 3600000),
};

function createSelectMock(userRole: string | null) {
  return spyOn(db, "select").mockImplementation(((fields?: any) => {
    // RBAC query from getUserOrgRole checks orgMemberships
    if (fields && fields.role) {
      return {
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve(userRole ? [{ orgId: testOrgId, role: userRole }] : []),
          }),
        }),
      };
    }
    // Fallback for run/repo queries inside route
    return {
      from: () => ({
        innerJoin: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ id: testRunId, status: "awaiting_approval" }]),
          }),
        }),
        where: () => ({
          limit: () => Promise.resolve([{ id: testRepoId, fullName: "org/repo", isActive: true }]),
        }),
      }),
    };
  }) as any);
}

describe("Task 133: Integration Test — RBAC Enforcement", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockUser,
      session: mockSession,
    });
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
  });

  describe("Run Approval RBAC (withRole: maintainer)", () => {
    it("returns 403 Forbidden when a Viewer tries to approve a run", async () => {
      const selectSpy = createSelectMock("viewer");
      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/runs/${testRunId}/approve`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ approved: true, userId: testUserId }),
          }
        );

        const res = await approveRunPost(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId, runId: testRunId }),
        });

        expect(res.status).toBe(403);
        const data = await res.json();
        expect(data.error).toBe("Forbidden: Insufficient permissions");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("returns 403 Forbidden when a Contributor tries to approve a run", async () => {
      const selectSpy = createSelectMock("contributor");
      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/runs/${testRunId}/approve`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ approved: true, userId: testUserId }),
          }
        );

        const res = await approveRunPost(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId, runId: testRunId }),
        });

        expect(res.status).toBe(403);
        const data = await res.json();
        expect(data.error).toBe("Forbidden: Insufficient permissions");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("allows Owner to approve a run (passes RBAC gate)", async () => {
      const selectSpy = createSelectMock("owner");
      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/runs/${testRunId}/approve`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ approved: true, userId: testUserId }),
          }
        );

        const res = await approveRunPost(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId, runId: testRunId }),
        });

        // Owner must not be forbidden (status should NOT be 403)
        expect(res.status).not.toBe(403);
      } finally {
        selectSpy.mockRestore();
      }
    });
  });

  describe("Guardrails Modification RBAC (withRole: maintainer)", () => {
    it("returns 403 Forbidden when a Viewer tries to change guardrails", async () => {
      const selectSpy = createSelectMock("viewer");
      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/guardrails`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: "Strict Security",
            description: "No hardcoded secrets",
            severity: "critical",
          }),
        });

        const res = await createGuardrailPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(403);
        const data = await res.json();
        expect(data.error).toBe("Forbidden: Insufficient permissions");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("returns 403 Forbidden when a Contributor tries to change guardrails", async () => {
      const selectSpy = createSelectMock("contributor");
      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/guardrails`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: "Strict Security",
            description: "No hardcoded secrets",
            severity: "critical",
          }),
        });

        const res = await createGuardrailPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(403);
        const data = await res.json();
        expect(data.error).toBe("Forbidden: Insufficient permissions");
      } finally {
        selectSpy.mockRestore();
      }
    });

    it("allows Owner to change guardrails (passes RBAC gate)", async () => {
      const selectSpy = createSelectMock("owner");
      const insertSpy = spyOn(db as any, "insert").mockImplementation((() => ({
        values: () => ({
          returning: async () => [{ id: "mock_guardrail_id" }],
        }),
      })) as any);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/guardrails`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: "Strict Security",
            description: "No hardcoded secrets",
            severity: "critical",
          }),
        });

        const res = await createGuardrailPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        // Owner must not be forbidden
        expect(res.status).not.toBe(403);
      } finally {
        selectSpy.mockRestore();
        insertSpy.mockRestore();
      }
    });
  });
});
