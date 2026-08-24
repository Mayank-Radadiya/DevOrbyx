import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { GET as listRepoIssues } from "../src/app/api/orgs/[orgId]/repos/[repoId]/issues/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a3333333-3333-3333-3333-333333333333";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testOtherOrgId = "b2222222-2222-2222-2222-222222222222";
const testRepoId = "c1111111-1111-1111-1111-111111111111";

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
  id: "sess_issues_test_123",
  userId: testUserId,
  token: "valid_issues_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Issues-Tester/1.0",
};

describe("Task 66: Repository Issues Listing API Suite", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
  });

  it("returns 400 Bad Request if repoId is invalid UUID", async () => {
    const selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: () => Promise.resolve([{ orgId: testOrgId, role: "viewer" }]),
        }),
      }),
    })) as any);

    try {
      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/invalid-uuid/issues`
      );
      const res = await listRepoIssues(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: "invalid-uuid" }),
      });

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Invalid repository ID");
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("allows viewers (minimum role) to list repository issues", async () => {
    let selectCount = 0;
    const mockIssues = [
      {
        id: "d1111111-1111-1111-1111-111111111111",
        repoId: testRepoId,
        githubIssueId: "gh_101",
        githubIssueNumber: 101,
        title: "Fix JWT session expiration handling",
        body: null,
        state: "open",
        authorGithubUsername: "octodev",
        labels: ["bug"],
        aiTriage: {
          classification: "bug",
          type: "bug",
          difficulty: "easy",
          confidence: 0.95,
          suggested_labels: ["bug", "p1"],
          priority: "high",
          missing_information: [],
          initial_response: "Thanks for the report.",
          potential_culprit_files: ["src/index.ts"],
          likely_files: ["src/index.ts"],
        },
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: "d2222222-2222-2222-2222-222222222222",
        repoId: testRepoId,
        githubIssueId: "gh_102",
        githubIssueNumber: 102,
        title: "Untriaged feature idea",
        body: null,
        state: "closed",
        authorGithubUsername: "someone",
        labels: [],
        aiTriage: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    const selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: () => {
            selectCount++;
            if (selectCount === 1) {
              // RBAC role lookup
              return Promise.resolve([{ orgId: testOrgId, role: "viewer" }]);
            }
            // Repo ownership check
            return Promise.resolve([{ id: testRepoId }]);
          },
          orderBy: () => ({
            limit: () => Promise.resolve(mockIssues),
          }),
        }),
      }),
    })) as any);

    try {
      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/issues`
      );
      const res = await listRepoIssues(req, {
        params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.issues.length).toBe(2);
      expect(data.issues[0].aiTriage.classification).toBe("bug");
      expect(data.issues[0].aiTriage.type).toBe("bug");
      expect(data.issues[0].aiTriage.difficulty).toBe("easy");
      expect(data.issues[0].aiTriage.confidence).toBe(0.95);
      expect(data.issues[0].aiTriage.priority).toBe("high");
      expect(data.issues[0].aiTriage.likely_files).toEqual(["src/index.ts"]);
      expect(data.issues[1].aiTriage).toBeNull();
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("returns 404 when repository belongs to another organization (Cross-Tenant Isolation)", async () => {
    let selectCount = 0;
    const selectSpy = spyOn(db, "select").mockImplementation((() => ({
      from: () => ({
        where: () => ({
          limit: () => {
            selectCount++;
            if (selectCount === 1) {
              return Promise.resolve([{ orgId: testOtherOrgId, role: "viewer" }]);
            }
            // Repo not found in this orgId
            return Promise.resolve([]);
          },
        }),
      }),
    })) as any);

    try {
      const req = new NextRequest(
        `http://localhost:3000/api/orgs/${testOtherOrgId}/repos/${testRepoId}/issues`
      );
      const res = await listRepoIssues(req, {
        params: Promise.resolve({ orgId: testOtherOrgId, repoId: testRepoId }),
      });

      expect(res.status).toBe(404);
      const data = await res.json();
      expect(data.error).toContain("Repository not found in this organization");
    } finally {
      selectSpy.mockRestore();
    }
  });
});
