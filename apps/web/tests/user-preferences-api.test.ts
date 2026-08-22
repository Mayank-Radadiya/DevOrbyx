import { describe, expect, it, spyOn, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import {
  GET as getPreferences,
  PATCH as patchPreferences,
} from "../src/app/api/user/preferences/route";
import { GET as getProfile, PATCH as patchProfile } from "../src/app/api/user/profile/route";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

type MockDbChain = {
  from: (table?: unknown) => MockDbChain;
  where: (condition?: unknown) => MockDbChain;
  limit: (n: number) => Promise<unknown[]>;
};
type MockDbClient = {
  select: (fields?: unknown) => MockDbChain;
  update: (table?: unknown) => {
    set: (values: unknown) => {
      where: (condition: unknown) => {
        returning: (fields?: unknown) => Promise<unknown[]>;
      };
    };
  };
};
const dbMock = db as unknown as MockDbClient;

const testUserId = "u1111111-1111-4111-8111-111111111111";

describe("Task 84: User Preferences & Profile API Suite", () => {
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
  });

  describe("GET /api/user/preferences", () => {
    it("returns 401 Unauthorized if unauthenticated", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
      activeSpies.push(authSpy);

      const req = new NextRequest("http://localhost:3000/api/user/preferences", {
        method: "GET",
      });

      const res = await getPreferences(req);
      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toContain("Unauthorized");
    });

    it("returns user preferences and profile for authenticated user", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: {
          id: testUserId,
          name: "Developer",
          email: "dev@company.com",
        },
        session: { id: "sess_1", userId: testUserId },
      });
      activeSpies.push(authSpy);

      const dbSpy = spyOn(dbMock, "select").mockImplementation(() => {
        const chain: MockDbChain = {
          from: () => chain,
          where: () => chain,
          limit: async () => [
            {
              id: testUserId,
              githubUsername: "octocat",
              email: "octocat@github.com",
              avatarUrl: "https://github.com/octocat.png",
              emailVerified: true,
            },
          ],
        };
        return chain;
      });
      activeSpies.push(dbSpy);

      const req = new NextRequest("http://localhost:3000/api/user/preferences", {
        method: "GET",
      });

      const res = await getPreferences(req);
      expect(res.status).toBe(200);
      const data = await res.json();

      expect(data.preferences).toBeDefined();
      expect(data.preferences.theme).toBe("system");
      expect(data.preferences.enableInAppNotifications).toBe(true);
      expect(data.preferences.enableEmailNotifications).toBe(true);
      expect(data.preferences.notifyOnAiPrReviews).toBe(true);
      expect(data.preferences.notifyOnAiIssueTriage).toBe(true);
      expect(data.user.githubUsername).toBe("octocat");
      expect(data.user.email).toBe("octocat@github.com");
    });
  });

  describe("PATCH /api/user/preferences", () => {
    it("returns 401 Unauthorized if unauthenticated", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
      activeSpies.push(authSpy);

      const req = new NextRequest("http://localhost:3000/api/user/preferences", {
        method: "PATCH",
        body: JSON.stringify({ enableInAppNotifications: false }),
      });

      const res = await patchPreferences(req);
      expect(res.status).toBe(401);
    });

    it("returns 400 Bad Request on empty or invalid request body", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "dev@company.com" },
        session: { id: "sess_1", userId: testUserId },
      });
      activeSpies.push(authSpy);

      const req = new NextRequest("http://localhost:3000/api/user/preferences", {
        method: "PATCH",
        body: "",
      });

      const res = await patchPreferences(req);
      expect(res.status).toBe(400);
    });

    it("successfully updates preferences with camelCase properties", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, name: "dev1", email: "dev@company.com" },
        session: { id: "sess_1", userId: testUserId },
      });
      activeSpies.push(authSpy);

      const req = new NextRequest("http://localhost:3000/api/user/preferences", {
        method: "PATCH",
        body: JSON.stringify({
          theme: "dark",
          enableInAppNotifications: false,
          notifyOnAiPrReviews: false,
        }),
      });

      const res = await patchPreferences(req);
      expect(res.status).toBe(200);
      const data = await res.json();

      expect(data.success).toBe(true);
      expect(data.preferences.theme).toBe("dark");
      expect(data.preferences.enableInAppNotifications).toBe(false);
      expect(data.preferences.notifyOnAiPrReviews).toBe(false);
    });

    it("supports snake_case preference payloads", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, name: "dev1", email: "dev@company.com" },
        session: { id: "sess_1", userId: testUserId },
      });
      activeSpies.push(authSpy);

      const req = new NextRequest("http://localhost:3000/api/user/preferences", {
        method: "PATCH",
        body: JSON.stringify({
          enable_in_app_notifications: true,
          enable_email_notifications: false,
          notify_on_ai_pr_reviews: true,
          notify_on_ai_issue_triage: false,
        }),
      });

      const res = await patchPreferences(req);
      expect(res.status).toBe(200);
      const data = await res.json();

      expect(data.success).toBe(true);
      expect(data.preferences.enableEmailNotifications).toBe(false);
      expect(data.preferences.notifyOnAiIssueTriage).toBe(false);
    });
  });

  describe("GET & PATCH /api/user/profile", () => {
    it("GET /api/user/profile returns 401 when unauthenticated", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
      activeSpies.push(authSpy);

      const req = new NextRequest("http://localhost:3000/api/user/profile", {
        method: "GET",
      });
      const res = await getProfile(req);
      expect(res.status).toBe(401);
    });

    it("PATCH /api/user/profile returns 400 on invalid name payload", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, email: "dev@company.com" },
        session: { id: "sess_1", userId: testUserId },
      });
      activeSpies.push(authSpy);

      const req = new NextRequest("http://localhost:3000/api/user/profile", {
        method: "PATCH",
        body: JSON.stringify({ name: "" }),
      });
      const res = await patchProfile(req);
      expect(res.status).toBe(400);
    });

    it("PATCH /api/user/profile updates display name", async () => {
      const authSpy = spyOn(authApi, "getSession").mockResolvedValue({
        user: { id: testUserId, name: "OldName", email: "dev@company.com" },
        session: { id: "sess_1", userId: testUserId },
      });
      activeSpies.push(authSpy);

      const dbUpdateSpy = spyOn(dbMock, "update").mockImplementation(() => {
        return {
          set: () => ({
            where: () => ({
              returning: async () => [
                {
                  id: testUserId,
                  githubUsername: "NewName",
                  email: "dev@company.com",
                  avatarUrl: "https://avatar.dev/new.png",
                },
              ],
            }),
          }),
        };
      });
      activeSpies.push(dbUpdateSpy);

      const req = new NextRequest("http://localhost:3000/api/user/profile", {
        method: "PATCH",
        body: JSON.stringify({ name: "NewName" }),
      });
      const res = await patchProfile(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.user.name).toBe("NewName");
    });
  });
});
