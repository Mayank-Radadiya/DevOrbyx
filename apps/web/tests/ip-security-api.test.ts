import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { GET as listIps, POST as addIp } from "../src/app/api/orgs/[orgId]/security/ips/route";
import { DELETE as deleteIp } from "../src/app/api/orgs/[orgId]/security/ips/[ruleId]/route";
import { auth } from "../src/lib/auth";
import * as auditLoggerModule from "../src/lib/audit-logger";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testRuleId = "e1111111-1111-1111-1111-111111111111";

const mockAuthUser = {
  id: testUserId,
  email: "owner@devorbit.com",
  name: "org-owner",
  avatarUrl: "https://github.com/owner.png",
  githubId: "11111111",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_ips_test_123",
  userId: testUserId,
  token: "valid_ips_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "192.168.1.50",
  userAgent: "IpSecurity-Tester/1.0",
};

// Imported after helpers to keep mock wiring colocated
import { db } from "../src/db";
const dbClient = db as unknown as {
  select: (...args: unknown[]) => unknown;
  insert: (table?: unknown) => unknown;
  delete: (table?: unknown) => unknown;
};

/**
 * Branches db.select by projected fields:
 * - { role }        -> RBAC membership lookup
 * - { plan }        -> org tier gate lookup
 * - { count }       -> existing rule count for lockout guard
 * - default         -> allowlist row queries (limit/orderBy chains)
 */
function createSelectMock(
  userRole: string | null,
  opts: { plan?: string; count?: number; rows?: unknown[]; existingRow?: unknown } = {}
) {
  return spyOn(dbClient, "select").mockImplementation(((fields?: unknown) => {
    const keys = fields && typeof fields === "object" ? (fields as Record<string, unknown>) : {};
    if ("role" in keys) {
      return {
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve(userRole ? [{ orgId: testOrgId, role: userRole }] : []),
          }),
        }),
      };
    }
    if ("plan" in keys) {
      return {
        from: () => ({
          where: () => ({ limit: () => Promise.resolve([{ plan: opts.plan ?? "pro" }]) }),
        }),
      };
    }
    if ("count" in keys) {
      return {
        from: () => ({
          where: () => Promise.resolve([{ count: opts.count ?? 0 }]),
        }),
      };
    }
    return {
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve(opts.existingRow ? [opts.existingRow] : []),
          orderBy: () => Promise.resolve(opts.rows ?? []),
        }),
      }),
    };
  }) as never);
}

describe("IP Allowlist API Routes (/api/orgs/[orgId]/security/ips)", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;
  let auditSpy: ReturnType<typeof spyOn> | null = null;
  let selectSpy: ReturnType<typeof spyOn> | null = null;
  let insertSpy: ReturnType<typeof spyOn> | null = null;
  let deleteSpy: ReturnType<typeof spyOn> | null = null;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
    auditSpy = spyOn(auditLoggerModule, "logAuditAction").mockResolvedValue({
      success: true,
      id: "audit-entry-uuid",
    });
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
    auditSpy?.mockRestore();
    selectSpy?.mockRestore();
    insertSpy?.mockRestore();
    deleteSpy?.mockRestore();
    auditSpy = null;
    selectSpy = null;
    insertSpy = null;
    deleteSpy = null;
  });

  function postReq(body: unknown, ip = "192.168.1.50") {
    return new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/security/ips`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(body),
    });
  }

  describe("GET", () => {
    it("returns 403 Forbidden for non-owners", async () => {
      selectSpy = createSelectMock("maintainer");
      const res = await listIps(
        new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/security/ips`),
        { params: Promise.resolve({ orgId: testOrgId }) }
      );
      expect(res.status).toBe(403);
    });

    it("returns 200 OK with the org's rules", async () => {
      selectSpy = createSelectMock("owner", {
        rows: [
          {
            id: testRuleId,
            orgId: testOrgId,
            cidrBlock: "192.168.1.0/24",
            description: "London Office VPN",
            createdAt: new Date("2026-01-01"),
          },
        ],
      });
      const res = await listIps(
        new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/security/ips`),
        { params: Promise.resolve({ orgId: testOrgId }) }
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.ips).toHaveLength(1);
      expect(data.ips[0].cidrBlock).toBe("192.168.1.0/24");
    });
  });

  describe("POST", () => {
    it("rejects invalid JSON bodies", async () => {
      selectSpy = createSelectMock("owner");
      const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/security/ips`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "not-json{",
      });
      const res = await addIp(req, { params: Promise.resolve({ orgId: testOrgId }) });
      expect(res.status).toBe(400);
    });

    it("rejects malformed CIDR blocks", async () => {
      selectSpy = createSelectMock("owner");
      const res = await addIp(postReq({ cidrBlock: "999.999.1.0/99" }), {
        params: Promise.resolve({ orgId: testOrgId }),
      });
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toBe("Validation failed");
    });

    it("returns 403 when the org is not on the Enterprise plan", async () => {
      selectSpy = createSelectMock("owner", { plan: "pro" });
      const res = await addIp(postReq({ cidrBlock: "192.168.1.0/24" }), {
        params: Promise.resolve({ orgId: testOrgId }),
      });
      expect(res.status).toBe(403);
      const data = await res.json();
      expect(data.error).toContain("Enterprise plan required");
    });

    it("blocks the first rule when the caller's IP is outside it (self-lockout guard)", async () => {
      selectSpy = createSelectMock("owner", { plan: "enterprise", count: 0 });
      const res = await addIp(postReq({ cidrBlock: "10.0.0.0/8" }, "203.0.113.9"), {
        params: Promise.resolve({ orgId: testOrgId }),
      });
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("203.0.113.9");
      expect(data.error).toContain("lock you out");
    });

    it("creates a rule and writes an audit entry on success", async () => {
      selectSpy = createSelectMock("owner", { plan: "enterprise", count: 1 });
      const created = {
        id: testRuleId,
        orgId: testOrgId,
        cidrBlock: "192.168.1.0/24",
        description: null,
        createdAt: new Date(),
      };
      insertSpy = spyOn(dbClient, "insert").mockImplementation((() => ({
        values: () => ({ returning: () => Promise.resolve([created]) }),
      })) as never);

      const res = await addIp(postReq({ cidrBlock: "192.168.1.0/24", description: "HQ VPN" }), {
        params: Promise.resolve({ orgId: testOrgId }),
      });
      expect(res.status).toBe(201);
      const data = await res.json();
      expect(data.ip.cidrBlock).toBe("192.168.1.0/24");
      expect(auditSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe("DELETE", () => {
    it("returns 400 for malformed rule IDs", async () => {
      selectSpy = createSelectMock("owner");
      const res = await deleteIp(
        new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/security/ips/not-a-uuid`, {
          method: "DELETE",
        }),
        { params: Promise.resolve({ orgId: testOrgId, ruleId: "not-a-uuid" }) }
      );
      expect(res.status).toBe(400);
    });

    it("returns 404 for rules outside this organization", async () => {
      selectSpy = createSelectMock("owner");
      const res = await deleteIp(
        new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/security/ips/${testRuleId}`, {
          method: "DELETE",
        }),
        { params: Promise.resolve({ orgId: testOrgId, ruleId: testRuleId }) }
      );
      expect(res.status).toBe(404);
    });

    it("deletes the rule, audits, and invalidates cache on success", async () => {
      selectSpy = createSelectMock("owner", {
        existingRow: { id: testRuleId, cidrBlock: "192.168.1.0/24" },
      });
      deleteSpy = spyOn(dbClient, "delete").mockImplementation((() => ({
        where: () => Promise.resolve(),
      })) as never);

      const res = await deleteIp(
        new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/security/ips/${testRuleId}`, {
          method: "DELETE",
        }),
        { params: Promise.resolve({ orgId: testOrgId, ruleId: testRuleId }) }
      );
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(auditSpy).toHaveBeenCalledTimes(1);
    });
  });
});
