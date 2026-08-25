import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST } from "../src/app/api/v1/scan/local/route";
import { auth } from "../src/lib/auth";
import * as auditLoggerModule from "../src/lib/audit-logger";
import { db, guardrails, orgMemberships } from "@/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const ORG_ID = "e1111111-1111-1111-1111-111111111111";
const USER_ID = "a2222222-2222-2222-2222-222222222222";

const mockSession = {
  user: {
    id: USER_ID,
    email: "developer@devorbit.com",
    name: "octodev",
    emailVerified: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  },
  session: {
    id: "sess_scan_test",
    userId: USER_ID,
    expiresAt: new Date(Date.now() + 3600000),
    createdAt: new Date(),
    updatedAt: new Date(),
  },
};

const mockRail = {
  id: "f1111111-1111-1111-1111-111111111111",
  orgId: ORG_ID,
  repoId: null,
  name: "No hardcoded secrets",
  description: "Never commit API keys or tokens.",
  severity: "strict",
  isActive: true,
};

function scanRequest(body: unknown): NextRequest {
  return new NextRequest("http://localhost:3000/api/v1/scan/local", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

interface DbMockOptions {
  membershipRole?: string | null;
  rails?: unknown[];
}

/**
 * Chainable select mock keyed on table identity, mirroring pat-auth-api.test.ts.
 * rbac's membership query ends in .limit(); the route's guardrails query awaits
 * .where() directly, so where() returns a thennable that also exposes limit().
 */
function mockDbSelect({ membershipRole, rails }: DbMockOptions): ReturnType<typeof spyOn> {
  return spyOn(db, "select").mockImplementation((() => ({
    from: (table: unknown) => {
      let rows: unknown[] = [];
      if (table === orgMemberships) {
        rows = membershipRole ? [{ orgId: ORG_ID, role: membershipRole }] : [];
      } else if (table === guardrails) {
        rows = rails ?? [];
      }
      const awaited = {
        limit: async () => rows,
        then: (res: (v: unknown) => void, rej: (e: unknown) => void) =>
          Promise.resolve(rows).then(res, rej),
      };
      return {
        innerJoin: () => ({ where: async () => rows }),
        where: () => awaited,
        then: awaited.then,
        limit: awaited.limit,
      };
    },
  })) as never);
}

describe("POST /api/v1/scan/local", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;
  let selectSpy: ReturnType<typeof spyOn> | null = null;
  let insertSpy: ReturnType<typeof spyOn> | null = null;
  let auditSpy: ReturnType<typeof spyOn> | null = null;
  let fetchSpy: ReturnType<typeof spyOn> | null = null;

  afterEach(() => {
    getSessionSpy?.mockRestore();
    selectSpy?.mockRestore();
    insertSpy?.mockRestore();
    auditSpy?.mockRestore();
    fetchSpy?.mockRestore();
    selectSpy = null;
    insertSpy = null;
    auditSpy = null;
    fetchSpy = null;
    delete process.env.LITELLM_MASTER_KEY;
    delete process.env.LITELLM_PROXY_URL;
    delete process.env.LITELLM_MODEL;
  });

  function mockAuthenticated(options: DbMockOptions): void {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue(mockSession);
    selectSpy = mockDbSelect(options);
    insertSpy = spyOn(db, "insert").mockImplementation((() => ({
      values: () => ({ returning: async () => [{ id: "guardrail-log-id" }] }),
    })) as never);
    auditSpy = spyOn(auditLoggerModule, "logAuditAction").mockResolvedValue({
      success: true,
      id: "audit-entry-id",
    });
  }

  it("returns 401 without credentials", async () => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue(null);

    const res = await POST(scanRequest({ orgId: ORG_ID, files: [] }));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBeDefined();
  });

  it("returns 400 with Validation failed on malformed body", async () => {
    mockAuthenticated({ membershipRole: "viewer" });

    const res = await POST(scanRequest({}));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Validation failed");
  });

  it("returns 403 when user is not a member of the org", async () => {
    mockAuthenticated({ membershipRole: null });

    const res = await POST(
      scanRequest({
        orgId: ORG_ID,
        files: [{ path: "a.ts", patch: "+ const x = 1;" }],
      })
    );
    expect(res.status).toBe(403);
    const body = await res.json();
    expect(body.error).toBe("Forbidden");
  });

  it("returns engine 'none' and clean result when org has zero active org-wide guardrails", async () => {
    mockAuthenticated({ membershipRole: "viewer", rails: [] });

    const res = await POST(
      scanRequest({
        orgId: ORG_ID,
        files: [{ path: "a.ts", patch: "+ const x = 1;" }],
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.engine).toBe("none");
    expect(body.clean).toBe(true);
    expect(body.violations).toEqual([]);
    expect(body.scannedFiles).toBe(1);
  });

  it("returns engine 'ai' with parsed LLM violations", async () => {
    mockAuthenticated({ membershipRole: "viewer", rails: [mockRail] });
    process.env.LITELLM_MASTER_KEY = "test-master-key";
    fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '{"violations":[{"file":"a.ts","line":3,"message":"hardcoded key","severity":"strict"}]}',
              },
            },
          ],
        }),
        { status: 200 }
      )
    );

    const res = await POST(
      scanRequest({
        orgId: ORG_ID,
        branch: "main",
        files: [{ path: "a.ts", patch: "+ const apiKey = 'sk-1234567890abcdef1234';" }],
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.engine).toBe("ai");
    expect(body.clean).toBe(false);
    expect(body.summary.strict).toBe(1);
    expect(body.violations[0]).toMatchObject({
      file: "a.ts",
      line: 3,
      message: "hardcoded key",
      severity: "strict",
    });
  });

  it("returns 400 when total patch size exceeds 1MB", async () => {
    mockAuthenticated({ membershipRole: "viewer" });

    const files = Array.from({ length: 200 }, (_, i) => ({
      path: `f${i}.ts`,
      // 80KB each (just under the per-file cap), 200 × 80KB ≈ 16MB total
      patch: "+" + "x".repeat(79_000),
    }));
    const res = await POST(scanRequest({ orgId: ORG_ID, files }));
    expect(res.status).toBe(400);
    const body = await res.json();
    expect(body.error).toBe("Validation failed");
  });

  it("coerces unknown AI severity to warning instead of dropping the violation", async () => {
    mockAuthenticated({ membershipRole: "viewer", rails: [mockRail] });
    process.env.LITELLM_MASTER_KEY = "test-master-key";
    fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content:
                  '{"violations":[{"file":"a.ts","line":3,"message":"hardcoded key","severity":"critical"},{"file":"b.ts","line":1,"message":"missing test","severity":"high"}]}',
              },
            },
          ],
        }),
        { status: 200 }
      )
    );

    const res = await POST(
      scanRequest({
        orgId: ORG_ID,
        files: [{ path: "a.ts", patch: "+ const apiKey = 'sk-1234567890abcdef1234';" }],
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.engine).toBe("ai");
    expect(body.clean).toBe(false);
    expect(body.summary.warning).toBe(2);
    expect(body.violations[0]).toMatchObject({
      file: "a.ts",
      line: 3,
      message: "hardcoded key",
      severity: "warning",
    });
  });

  it("falls back to heuristics and flags ghp_ token when LLM is unavailable", async () => {
    mockAuthenticated({ membershipRole: "viewer", rails: [mockRail] });
    process.env.LITELLM_MASTER_KEY = "test-master-key";
    fetchSpy = spyOn(globalThis, "fetch").mockRejectedValue(new Error("LLM proxy down"));

    const secretPatch = '+ const GITHUB_TOKEN = "ghp_abcdefghijklmnopqrstuvwxyz0123456789ABCD";';
    const res = await POST(
      scanRequest({
        orgId: ORG_ID,
        files: [{ path: "config.ts", patch: secretPatch }],
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.engine).toBe("heuristic-fallback");
    expect(body.clean).toBe(false);
    expect(body.summary.strict).toBeGreaterThanOrEqual(1);
    expect(body.violations[0].severity).toBe("strict");
    expect(JSON.stringify(body.violations).toLowerCase()).toContain("github token");
  });

  it("falls back to heuristics and stays clean on benign patches when LLM is unavailable", async () => {
    mockAuthenticated({ membershipRole: "viewer", rails: [mockRail] });
    process.env.LITELLM_MASTER_KEY = "test-master-key";
    fetchSpy = spyOn(globalThis, "fetch").mockRejectedValue(new Error("LLM proxy down"));

    const res = await POST(
      scanRequest({
        orgId: ORG_ID,
        files: [{ path: "math.ts", patch: "+ const x = 1 + 2;" }],
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.engine).toBe("heuristic-fallback");
    expect(body.clean).toBe(true);
    expect(body.violations).toEqual([]);
  });
});
