import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { GET as footprintGet } from "../src/app/api/orgs/[orgId]/footprint/route";
import { auth } from "../src/lib/auth";
import { db, readDb } from "../src/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b2222222-2222-2222-2222-222222222222";

const mockAuthUser = {
  id: testUserId,
  email: "owner@devorbit.com",
  name: "Owner",
  avatarUrl: "https://github.com/owner.png",
  githubId: "12345678",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_footprint_test_123",
  userId: testUserId,
  token: "valid_footprint_session_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Footprint-Tester/1.0",
};

let activeSpies: Array<{ mockRestore: () => void }> = [];

afterEach(() => {
  activeSpies.forEach((s) => s.mockRestore());
  activeSpies = [];
});

function stubAuth() {
  activeSpies.push(
    spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    })
  );
}

/** Role lookup runs against `db`; footprint counts run against `readDb`. */
function stubRole(role: string | null) {
  activeSpies.push(
    spyOn(db as any, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: async () => (role ? [{ orgId: testOrgId, role }] : []),
        }),
      }),
    })) as any)
  );
}

/** Counts resolve in query order: repos, embeddings, codeEmbeddings, eventLogs. */
function stubFootprintCounts(counts: [number, number, number, number]) {
  let call = 0;
  activeSpies.push(
    spyOn(readDb as any, "select").mockImplementation((() => ({
      from: () => ({
        where: async () => [{ count: counts[call++] ?? 0 }],
        innerJoin: () => ({
          where: async () => [{ count: counts[call++] ?? 0 }],
        }),
      }),
    })) as any)
  );
}

function getReq() {
  return new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/footprint`, {
    method: "GET",
  });
}

describe("GET /api/orgs/[orgId]/footprint", () => {
  it("returns repo count and storage estimate for maintainer+", async () => {
    stubAuth();
    stubRole("owner");
    // 3 repos, 1000 embeddings, 500 code embeddings, 200 event logs:
    // bytes = 1500*2048 + 200*1024 = 3276800 → 3.13 MB
    stubFootprintCounts([3, 1000, 500, 200]);

    const res = await footprintGet(getReq(), {
      params: Promise.resolve({ orgId: testOrgId }),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.repoCount).toBe(3);
    expect(data.embeddingRows).toBe(1000);
    expect(data.codeEmbeddingRows).toBe(500);
    expect(data.totalEmbeddingRows).toBe(1500);
    expect(data.eventLogRows).toBe(200);
    expect(data.storageBytes).toBe(1500 * 2048 + 200 * 1024);
    expect(data.storageMB).toBe(Number(((1500 * 2048 + 200 * 1024) / 1048576).toFixed(2)));
  });

  it("handles zero-data orgs gracefully (0 MB, no errors)", async () => {
    stubAuth();
    stubRole("maintainer");
    stubFootprintCounts([0, 0, 0, 0]);

    const res = await footprintGet(getReq(), {
      params: Promise.resolve({ orgId: testOrgId }),
    });
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.repoCount).toBe(0);
    expect(data.storageBytes).toBe(0);
    expect(data.storageMB).toBe(0);
  });

  it("returns 403 for contributors (below maintainer gate)", async () => {
    stubAuth();
    stubRole("contributor");

    const res = await footprintGet(getReq(), {
      params: Promise.resolve({ orgId: testOrgId }),
    });
    expect(res.status).toBe(403);
  });
});
