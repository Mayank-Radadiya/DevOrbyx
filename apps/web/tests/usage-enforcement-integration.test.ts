import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST as activateRepoPost } from "../src/app/api/orgs/[orgId]/repos/route";
import { POST as chatPost } from "../src/app/api/orgs/[orgId]/repos/[repoId]/chat/route";
import { POST as createOrgPost } from "../src/app/api/orgs/route";
import {
  handlePullRequestEvent,
  type GitHubPullRequestPayload,
} from "../src/lib/webhooks/pull_request";
import { auth } from "../src/lib/auth";
import { db, orgUsage, chatSessions } from "../src/db";
import * as githubLib from "../src/lib/github";
import * as usageModule from "../src/lib/billing/usage";
import { UsageLimitExceededError } from "../src/lib/billing/usage";

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testRepoId = "c1111111-1111-1111-1111-111111111111";
const testSessionId = "d1111111-1111-1111-1111-111111111112";

const mockOwnedSession = {
  id: testSessionId,
  repoId: testRepoId,
  userId: testUserId,
  title: "Usage Test Session",
  createdAt: new Date("2026-08-24T10:00:00Z"),
  updatedAt: new Date("2026-08-24T10:00:00Z"),
};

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
  id: "sess_integration_test_123",
  userId: testUserId,
  token: "valid_integration_test_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Integration-Tester/1.0",
};

describe("Task 75: Plan Enforcement & Integration Suite", () => {
  let getSessionSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    getSessionSpy = spyOn(auth.api as any, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });
  });

  afterEach(() => {
    getSessionSpy?.mockRestore();
  });

  describe("Repo Activation API (Task 47 Integration)", () => {
    it("Acceptance Criteria 1: Attempting to activate a 2nd repository on the free plan is blocked with a 402 error", async () => {
      // 1. RBAC check: maintainer
      // 2. Org check: free plan with installation ID
      // 3. Existing repo check: not already active
      // 4. Active repos count: 1 (max reached for free)
      let selectCount = 0;
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => {
            selectCount++;
            if (selectCount === 1) {
              // RBAC role
              return { limit: () => Promise.resolve([{ orgId: testOrgId, role: "maintainer" }]) };
            }
            if (selectCount === 2) {
              // Target org
              return {
                limit: () =>
                  Promise.resolve([
                    {
                      id: testOrgId,
                      plan: "free",
                      githubInstallationId: "12345678",
                    },
                  ]),
              };
            }
            if (selectCount === 3) {
              // Foreign repo cross-org check
              return { limit: () => Promise.resolve([]) };
            }
            if (selectCount === 4) {
              // Existing repo check (not active yet)
              return { limit: () => Promise.resolve([]) };
            }
            // Active repos query: 1 already active repo
            return Promise.resolve([{ id: "repo-already-active-1" }]);
          },
        }),
      })) as any);

      const octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockReturnValue({
        paginate: async () => [{ id: 987654, full_name: "acme/second-repo" }],
        rest: { apps: { listReposAccessibleToInstallation: () => {} } },
      } as any);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            github_repo_id: 987654,
            full_name: "acme/second-repo",
            default_branch: "main",
          }),
        });

        const res = await activateRepoPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(402);
        const data = await res.json();
        expect(data.error).toContain("Repository limit reached");
        expect(data.code).toBe("USAGE_LIMIT_EXCEEDED");
        expect(data.limit).toBe(1);
        expect(data.currentUsage).toBe(1);
        expect(data.plan).toBe("free");
      } finally {
        selectSpy.mockRestore();
        octokitSpy.mockRestore();
      }
    });

    it("allows activating a 2nd repository on the pro plan (maxRepos: 100)", async () => {
      let selectCount = 0;
      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => {
            selectCount++;
            if (selectCount === 1) {
              return { limit: () => Promise.resolve([{ orgId: testOrgId, role: "maintainer" }]) };
            }
            if (selectCount === 2) {
              return {
                limit: () =>
                  Promise.resolve([
                    {
                      id: testOrgId,
                      plan: "pro",
                      githubInstallationId: "12345678",
                    },
                  ]),
              };
            }
            if (selectCount === 3) {
              // Foreign repo cross-org check
              return { limit: () => Promise.resolve([]) };
            }
            if (selectCount === 4) {
              // Existing repo check
              return { limit: () => Promise.resolve([]) };
            }
            // Active repos list: 1 active repo (1 < 100)
            return Promise.resolve([{ id: "repo-1" }]);
          },
        }),
      })) as any);

      const octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockReturnValue({
        paginate: async () => [{ id: 987654, full_name: "acme/second-repo" }],
        rest: { apps: { listReposAccessibleToInstallation: () => {} } },
      } as any);

      const insertSpy = spyOn(db, "insert").mockImplementation((() => ({
        values: () => ({
          onConflictDoUpdate: () => ({
            returning: () =>
              Promise.resolve([
                {
                  id: testRepoId,
                  orgId: testOrgId,
                  fullName: "acme/second-repo",
                  isActive: true,
                },
              ]),
          }),
          onConflictDoNothing: () => ({
            returning: () => Promise.resolve([]),
          }),
        }),
      })) as any);

      try {
        const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            github_repo_id: 987654,
            full_name: "acme/second-repo",
            default_branch: "main",
          }),
        });

        const res = await activateRepoPost(req, {
          params: Promise.resolve({ orgId: testOrgId }),
        });

        expect(res.status).toBe(201);
      } finally {
        selectSpy.mockRestore();
        octokitSpy.mockRestore();
        insertSpy.mockRestore();
      }
    });
  });

  describe("Chat API (Task 66 Integration)", () => {
    it("Acceptance Criteria 2: Making 51 chat queries on free plan correctly blocks the 51st query and returns upgrade message", async () => {
      // Mock RBAC, active repo, and owned session (one lookup per request;
      // quota check throws before the session lookup is reached)
      const selectSpy = spyOn(db, "select").mockImplementation(((fields?: any) => {
        if (fields && fields.role) {
          return {
            from: () => ({
              where: () => ({
                limit: () => Promise.resolve([{ orgId: testOrgId, role: "contributor" }]),
              }),
            }),
          };
        }
        return {
          from: (table: unknown) => ({
            where: () => ({
              limit: () =>
                Promise.resolve(
                  table === chatSessions
                    ? [mockOwnedSession]
                    : [
                        {
                          id: testRepoId,
                          orgId: testOrgId,
                          fullName: "acme/devorbit-engine",
                          isActive: true,
                        },
                      ]
                ),
            }),
          }),
        };
      }) as any);

      // Mock checkAndIncrementUsage throwing UsageLimitExceededError on 51st query
      const usageSpy = spyOn(usageModule, "checkAndIncrementUsage").mockImplementation(async () => {
        throw new UsageLimitExceededError("Monthly chat query limit of 50 reached for free plan", {
          orgId: testOrgId,
          metric: "chat_queries",
          limit: 50,
          currentUsage: 50,
          plan: "free",
        });
      });

      try {
        const req = new NextRequest(
          `http://localhost:3000/api/orgs/${testOrgId}/repos/${testRepoId}/chat`,
          {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              sessionId: testSessionId,
              messages: [
                { orgId: testOrgId, role: "user", content: "Explain the authentication flow." },
              ],
            }),
          }
        );

        const res = await chatPost(req, {
          params: Promise.resolve({ orgId: testOrgId, repoId: testRepoId }),
        });

        expect(res.status).toBe(402);
        const data = await res.json();
        expect(data.error).toBe("You have reached your monthly chat limit. Please upgrade.");
        expect(data.code).toBe("USAGE_LIMIT_EXCEEDED");
        expect(data.limit).toBe(50);
        expect(data.currentUsage).toBe(50);
      } finally {
        selectSpy.mockRestore();
        usageSpy.mockRestore();
      }
    });
  });

  describe("PR Review Webhook (Task 63 Integration)", () => {
    it("skips PR review when organization has reached monthly PR review quota", async () => {
      const mockActiveRepo = {
        id: testRepoId,
        orgId: testOrgId,
        githubRepoId: "987654321",
        fullName: "acme-corp/project-brain",
        defaultBranch: "main",
        isActive: true,
        aiIssueTriageEnabled: true,
        aiPrReviewEnabled: true,
        ingestionStatus: "ready" as const,
      };

      const selectSpy = spyOn(db, "select").mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([mockActiveRepo]),
          }),
        }),
      })) as any);

      const usageSpy = spyOn(usageModule, "checkAndIncrementUsage").mockImplementation(async () => {
        throw new UsageLimitExceededError("Monthly PR review limit of 10 reached for free plan", {
          orgId: testOrgId,
          metric: "pr_reviews",
          limit: 10,
          currentUsage: 10,
          plan: "free",
        });
      });

      const payload: GitHubPullRequestPayload = {
        action: "opened",
        number: 42,
        pull_request: {
          id: 10001,
          number: 42,
          state: "open",
          title: "feat: add feature",
          head: { sha: "sha123" },
        } as any,
        repository: {
          id: "987654321",
          name: "project-brain",
          full_name: "acme-corp/project-brain",
        },
      };

      try {
        const result = await handlePullRequestEvent(payload);
        expect(result.status).toBe("ignored");
        expect(result.reason).toContain("Monthly AI PR review limit reached");
      } finally {
        selectSpy.mockRestore();
        usageSpy.mockRestore();
      }
    });
  });

  describe("Organization Creation (Org Initialization)", () => {
    it("simultaneously creates org_usage row when a new org is created via POST /api/orgs", async () => {
      let insertedUsage = false;

      const txSpy = spyOn(db, "transaction").mockImplementation(async (callback: any) => {
        const fakeTx = {
          insert: (table: any) => ({
            values: (val: any) => {
              if (table === orgUsage) {
                insertedUsage = true;
                expect(val.billingCycleStart).toBeDefined();
                expect(val.activeRepos).toBe(0);
                expect(val.monthlyPrReviews).toBe(0);
                expect(val.monthlyChatQueries).toBe(0);
              }
              return {
                returning: () =>
                  Promise.resolve([
                    {
                      id: "org-new-123",
                      name: "New Org",
                      slug: "new-org",
                      plan: "free",
                      createdAt: new Date(),
                      updatedAt: new Date(),
                    },
                  ]),
              };
            },
          }),
          update: () => ({
            set: () => ({
              where: () => Promise.resolve(),
            }),
          }),
        };
        return callback(fakeTx);
      });

      try {
        const req = new NextRequest("http://localhost:3000/api/orgs", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            name: "New Org",
            slug: "new-org",
          }),
        });

        const res = await createOrgPost(req);
        expect(res.status).toBe(201);
        expect(insertedUsage).toBe(true);
      } finally {
        txSpy.mockRestore();
      }
    });
  });
});
