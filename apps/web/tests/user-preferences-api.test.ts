import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import {
  GET as getPreferences,
  PATCH as patchPreferences,
} from "../src/app/api/user/preferences/route";
import { auth } from "../src/lib/auth";
import { db, userPreferences } from "../src/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbClient = {
  select: (fields?: unknown) => unknown;
  insert: (table?: unknown) => unknown;
};
const dbMock = db as unknown as MockDbClient;

const userAId = "a1111111-1111-4111-8111-111111111111";
const userBId = "b2222222-2222-4222-8222-222222222222";

const mockAuthUserA = {
  id: userAId,
  email: "userA@devorbit.com",
  name: "userA",
};

/**
 * Builds a thenable Drizzle-style chain that supports both query paths used by
 * the preferences routes:
 * - select().from().where().limit() -> resolves `rows`
 * - insert().values().onConflictDoUpdate().returning() -> resolves `returned`
 * Captures values/conflict args so tests can assert what would be written.
 */
type DbChain = {
  from: (t?: unknown) => DbChain;
  where: (c?: unknown) => DbChain;
  limit: (n: number) => Promise<unknown[]>;
  values: (v: Record<string, unknown>) => DbChain;
  onConflictDoUpdate: (a: Record<string, unknown>) => DbChain;
  returning: () => Promise<unknown[]>;
};

function buildDbChain(
  rows: unknown[],
  returned: unknown[],
  capture?: { values?: Record<string, unknown>; conflict?: Record<string, unknown> }
): DbChain {
  const chain: Record<string, unknown> = {};
  chain.from = () => chain;
  chain.where = () => chain;
  chain.limit = (() => Promise.resolve(rows)) as unknown as (n: number) => Promise<unknown[]>;
  chain.values = (vals: Record<string, unknown>) => {
    if (capture) capture.values = vals;
    return chain;
  };
  chain.onConflictDoUpdate = (arg: Record<string, unknown>) => {
    if (capture) capture.conflict = arg;
    return chain;
  };
  chain.returning = () => Promise.resolve(returned);
  return chain as DbChain;
}

describe("Task 83: User Preferences API (/api/user/preferences)", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("GET /api/user/preferences", () => {
    it("returns 401 Unauthorized if caller is unauthenticated", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
      activeSpies.push(authSpy);

      const req = new NextRequest("http://localhost:3000/api/user/preferences");
      const res = await getPreferences(req);

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toBeDefined();
    });

    it("returns default preferences when no row exists for the user", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUserA,
        session: { id: "sess_a" },
      });
      activeSpies.push(authSpy);

      // Newly signed-up user: no preference row in the database
      const dbSpy = spyOn(dbMock, "select").mockReturnValue(
        buildDbChain([], []) as unknown as ReturnType<(fields?: unknown) => unknown>
      );
      activeSpies.push(dbSpy);

      const req = new NextRequest("http://localhost:3000/api/user/preferences");
      const res = await getPreferences(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.preferences).toEqual({
        emailNotifications: true,
        inAppNotifications: true,
        notifyOnPrReview: true,
        notifyOnIssueTriage: true,
        theme: "system",
      });
    });

    it("returns stored preferences when a row exists for the user", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUserA,
        session: { id: "sess_a" },
      });
      activeSpies.push(authSpy);

      const storedRow = {
        id: "f6666666-6666-4666-8666-666666666666",
        userId: userAId,
        emailNotifications: false,
        inAppNotifications: true,
        notifyOnPrReview: false,
        notifyOnIssueTriage: true,
        theme: "dark",
        createdAt: new Date(),
        updatedAt: new Date(),
      };

      const dbSpy = spyOn(dbMock, "select").mockReturnValue(
        buildDbChain([storedRow], []) as unknown as ReturnType<(fields?: unknown) => unknown>
      );
      activeSpies.push(dbSpy);

      const req = new NextRequest("http://localhost:3000/api/user/preferences");
      const res = await getPreferences(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.preferences.emailNotifications).toBe(false);
      expect(data.preferences.notifyOnPrReview).toBe(false);
      expect(data.preferences.theme).toBe("dark");
    });
  });

  describe("PATCH /api/user/preferences", () => {
    it("returns 401 Unauthorized if caller is unauthenticated", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
      activeSpies.push(authSpy);

      const req = new NextRequest("http://localhost:3000/api/user/preferences", {
        method: "PATCH",
        body: JSON.stringify({ theme: "dark" }),
      });
      const res = await patchPreferences(req);

      expect(res.status).toBe(401);
    });

    it("returns 400 Bad Request for an invalid theme value", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUserA,
        session: { id: "sess_a" },
      });
      activeSpies.push(authSpy);

      const req = new NextRequest("http://localhost:3000/api/user/preferences", {
        method: "PATCH",
        body: JSON.stringify({ theme: "hotdog" }),
      });
      const res = await patchPreferences(req);

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toBeDefined();
    });

    it("upserts a partial update scoped to the authenticated user", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUserA,
        session: { id: "sess_a" },
      });
      activeSpies.push(authSpy);

      const updatedRow = {
        id: "f6666666-6666-4666-8666-666666666666",
        userId: userAId,
        emailNotifications: true,
        inAppNotifications: true,
        notifyOnPrReview: false,
        notifyOnIssueTriage: true,
        theme: "system",
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      const capture: { values?: Record<string, unknown>; conflict?: Record<string, unknown> } = {};
      const chain = buildDbChain([], [updatedRow], capture);

      const insertSpy = spyOn(dbMock, "insert").mockReturnValue(chain as never);
      activeSpies.push(insertSpy);

      const req = new NextRequest("http://localhost:3000/api/user/preferences", {
        method: "PATCH",
        body: JSON.stringify({ notifyOnPrReview: false }),
      });
      const res = await patchPreferences(req);

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.preferences.notifyOnPrReview).toBe(false);

      // Upsert must target the unique user_id conflict and write session user's id
      expect(capture.values?.userId).toBe(userAId);
      expect(capture.conflict?.target).toBe(userPreferences.userId);
      const set = capture.conflict?.set as Record<string, unknown> | undefined;
      expect(set?.notifyOnPrReview).toBe(false);
    });

    it("The Strict Isolation Test: userId supplied in the payload never overrides the session user", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: mockAuthUserA,
        session: { id: "sess_a" },
      });
      activeSpies.push(authSpy);

      const updatedRow = { id: "f6666666-6666-4666-8666-666666666666", userId: userBId };
      const capture: { values?: Record<string, unknown>; conflict?: Record<string, unknown> } = {};
      const chain = buildDbChain([], [updatedRow], capture);

      const insertSpy = spyOn(dbMock, "insert").mockReturnValue(chain as never);
      activeSpies.push(insertSpy);

      // Attacker tries to patch User B's preferences by injecting userId
      const req = new NextRequest("http://localhost:3000/api/user/preferences", {
        method: "PATCH",
        body: JSON.stringify({ userId: userBId, emailNotifications: false }),
      });
      const res = await patchPreferences(req);

      expect(res.status).toBe(200);
      // Written row must belong to the authenticated User A, not the injected id
      expect(capture.values?.userId).toBe(userAId);
    });
  });
});
