import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import { signSlackState } from "../src/lib/slack/state";
import { GET as callbackGet } from "../src/app/api/slack/oauth/callback/route";
import { GET as startGet } from "../src/app/api/slack/oauth/start/route";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbSelect = {
  select: (fields?: unknown) => unknown;
};
const dbMock = db as unknown as MockDbSelect;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b2222222-2222-2222-2222-222222222222";

const mockAuthUser = {
  id: testUserId,
  email: "owner@devorbit.com",
  name: "orgowner",
  avatarUrl: null,
  githubId: "12345",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_slack_test",
  userId: testUserId,
  token: "valid_slack_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Slack-OAuth-Tester/1.0",
};

function mockMembership(role: string) {
  return spyOn(dbMock, "select").mockImplementationOnce(
    () =>
      ({
        from: () => ({
          where: () => ({
            limit: async () => [{ orgId: testOrgId, role }],
          }),
        }),
      }) as unknown
  );
}

let previousStateSecret: string | undefined;

beforeEach(() => {
  previousStateSecret = process.env.SLACK_STATE_SECRET;
  process.env.SLACK_STATE_SECRET = "local-test-state-secret-at-least-32-characters";
});

afterEach(() => {
  delete process.env.SLACK_CLIENT_ID;
  if (previousStateSecret === undefined) delete process.env.SLACK_STATE_SECRET;
  else process.env.SLACK_STATE_SECRET = previousStateSecret;
});

describe("Task 164: Slack OAuth routes", () => {
  describe("GET /api/slack/oauth/callback — state verification", () => {
    it("rejects a tampered state with 400 before any Slack/DB call", async () => {
      const valid = await signSlackState({ orgId: testOrgId, userId: testUserId });
      const [header, payload, signature] = valid.split(".");
      const alteredSignature = (signature.startsWith("a") ? "b" : "a") + signature.slice(1);
      const tampered = `${header}.${payload}.${alteredSignature}`;
      const fetchSpy = spyOn(globalThis, "fetch");

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/slack/oauth/callback?code=abc&state=${encodeURIComponent(tampered)}`
        );
        const res = await callbackGet(req);
        expect(res.status).toBe(400);
        const data = await res.json();
        expect(data.error).toBeDefined();
        expect(fetchSpy).not.toHaveBeenCalled();
      } finally {
        fetchSpy.mockRestore();
      }
    });

    it("refuses to issue state when signing credentials are unavailable", async () => {
      const previousEncryptionKey = process.env.ENCRYPTION_KEY;
      delete process.env.SLACK_STATE_SECRET;
      delete process.env.ENCRYPTION_KEY;
      try {
        await expect(signSlackState({ orgId: testOrgId, userId: testUserId })).rejects.toThrow();
      } finally {
        if (previousEncryptionKey !== undefined) process.env.ENCRYPTION_KEY = previousEncryptionKey;
      }
    });

    it("refuses valid state after the owner's access is removed", async () => {
      const state = await signSlackState({ orgId: testOrgId, userId: testUserId });
      const select = mockMembership("viewer");
      const fetchStub = spyOn(globalThis, "fetch").mockResolvedValue(Response.json({ ok: false }));
      try {
        const res = await callbackGet(
          new NextRequest(`http://localhost/api/slack/oauth/callback?code=local&state=${state}`)
        );
        expect(res.status).toBe(403);
        expect(fetchStub).not.toHaveBeenCalled();
      } finally {
        select.mockRestore();
        fetchStub.mockRestore();
      }
    });

    it("rejects missing code/state with 400", async () => {
      const req = new NextRequest("http://localhost:3000/api/slack/oauth/callback");
      const res = await callbackGet(req);
      expect(res.status).toBe(400);
    });
  });

  describe("GET /api/slack/oauth/start — owner gate", () => {
    it("returns 401 when unauthenticated", async () => {
      const req = new NextRequest(`http://localhost:3000/api/slack/oauth/start?orgId=${testOrgId}`);
      const res = await startGet(req);
      expect(res.status).toBe(401);
    });

    it("returns 403 when orgId is missing or invalid", async () => {
      const sessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });
      try {
        const req = new NextRequest("http://localhost:3000/api/slack/oauth/start");
        const res = await startGet(req);
        expect(res.status).toBe(403);
      } finally {
        sessionSpy.mockRestore();
      }
    });

    it("returns 403 for non-owners (contributor)", async () => {
      const sessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });
      const selectSpy = mockMembership("contributor");
      try {
        const req = new NextRequest(
          `http://localhost:3000/api/slack/oauth/start?orgId=${testOrgId}`
        );
        const res = await startGet(req);
        expect(res.status).toBe(403);
      } finally {
        sessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });

    it("redirects owners to Slack authorize with signed state", async () => {
      process.env.SLACK_CLIENT_ID = "test-client-id";
      const sessionSpy = spyOn(authApi, "getSession").mockResolvedValueOnce({
        user: mockAuthUser,
        session: mockAuthSession,
      });
      const selectSpy = mockMembership("owner");
      try {
        const req = new NextRequest(
          `http://localhost:3000/api/slack/oauth/start?orgId=${testOrgId}`
        );
        const res = await startGet(req);
        expect([301, 302, 307, 308]).toContain(res.status);
        const location = res.headers.get("location") || "";
        expect(location).toContain("https://slack.com/oauth/v2/authorize");
        expect(location).toContain("state=");
      } finally {
        sessionSpy.mockRestore();
        selectSpy.mockRestore();
      }
    });
  });
});
