import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { GET as getRepos } from "../src/app/api/orgs/[orgId]/repos/route";
import { GET as getAuditLogs } from "../src/app/api/orgs/[orgId]/audit-logs/route";
import { GET as getAiActions } from "../src/app/api/orgs/[orgId]/ai-actions/route";
import { hashToken } from "../src/lib/pat";
import { db, personalAccessTokens, users, orgMemberships, repos, auditLogs, aiActions } from "@/db";

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const validPat = "do_pat_11223344556677889900aabbccddeeff11223344556677889900aabbccddeeff";
const hashedPat = hashToken(validPat);

const mockUser = {
  id: testUserId,
  email: "developer@devorbit.com",
  githubUsername: "octodev",
  avatarUrl: "https://github.com/octodev.png",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockPatRecord = {
  id: "pat-1111-uuid",
  userId: testUserId,
  name: "Automation Token",
  tokenHash: hashedPat,
  prefix: "do_pat_11223344",
  expiresAt: new Date(Date.now() + 86400000),
  lastUsedAt: null,
  createdAt: new Date(),
};

describe("Task 100: Developer Core REST Endpoints Authenticated via Personal Access Tokens", () => {
  let dbSelectSpy: ReturnType<typeof spyOn>;
  let dbUpdateSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    dbUpdateSpy = spyOn(db, "update").mockImplementation((() => ({
      set: () => ({
        where: () => Promise.resolve(),
      }),
    })) as never);
  });

  afterEach(() => {
    dbUpdateSpy.mockRestore();
    if (dbSelectSpy) dbSelectSpy.mockRestore();
  });

  it("GET /api/orgs/[orgId]/repos successfully accepts Personal Access Token (PAT) with viewer role", async () => {
    const mockReposList = [
      {
        id: "repo-1111-uuid",
        orgId: testOrgId,
        githubRepoId: "123456789",
        fullName: "devorbit/core-engine",
        defaultBranch: "main",
        isActive: true,
        ingestionStatus: "completed",
        testCommand: "bun test",
        lintCommand: "bun run lint",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];

    dbSelectSpy = spyOn(db, "select").mockImplementation(((_fields?: any) => ({
      from: (table: any) => {
        if (table === personalAccessTokens || table?.name === "personal_access_tokens") {
          return {
            where: () => ({
              limit: async () => [mockPatRecord],
            }),
          };
        }
        if (table === users || table?.name === "users") {
          return {
            where: () => ({
              limit: async () => [mockUser],
            }),
          };
        }
        if (table === orgMemberships || table?.name === "org_memberships") {
          return {
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "viewer" }],
            }),
          };
        }
        if (table === repos || table?.name === "repos") {
          return {
            where: () => ({
              orderBy: async () => mockReposList,
            }),
          };
        }
        return {
          where: () => ({
            limit: async () => [],
            orderBy: async () => [],
          }),
        };
      },
    })) as never);

    const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos`, {
      headers: {
        authorization: `Bearer ${validPat}`,
      },
    });

    const res = await getRepos(req, {
      params: Promise.resolve({ orgId: testOrgId }),
    });

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(Array.isArray(data)).toBe(true);
    expect(data.length).toBe(1);
    expect(data[0].fullName).toBe("devorbit/core-engine");
  });

  it("GET /api/orgs/[orgId]/audit-logs successfully accepts PAT with maintainer role", async () => {
    const mockAuditLogRows = [
      {
        id: "log-1111-uuid",
        orgId: testOrgId,
        actorId: testUserId,
        action: "repo.activated",
        targetType: "repo",
        targetId: "repo-1111-uuid",
        metadata: { fullName: "devorbit/core-engine" },
        createdAt: new Date(),
        actor: {
          id: testUserId,
          email: "developer@devorbit.com",
          githubUsername: "octodev",
          avatarUrl: "https://github.com/octodev.png",
        },
      },
    ];

    dbSelectSpy = spyOn(db, "select").mockImplementation(((_fields?: any) => ({
      from: (table: any) => {
        if (table === personalAccessTokens || table?.name === "personal_access_tokens") {
          return {
            where: () => ({
              limit: async () => [mockPatRecord],
            }),
          };
        }
        if (table === users || table?.name === "users") {
          return {
            where: () => ({
              limit: async () => [mockUser],
            }),
          };
        }
        if (table === orgMemberships || table?.name === "org_memberships") {
          return {
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "maintainer" }],
            }),
          };
        }
        if (table === auditLogs || table?.name === "audit_logs") {
          // Count query or Rows query
          return {
            where: async () => [{ count: 1 }],
            leftJoin: () => ({
              where: () => ({
                orderBy: () => ({
                  limit: () => ({
                    offset: async () => mockAuditLogRows,
                  }),
                }),
              }),
            }),
          };
        }
        return {
          where: () => ({
            limit: async () => [],
            orderBy: async () => [],
          }),
        };
      },
    })) as never);

    const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/audit-logs`, {
      headers: {
        authorization: `Bearer ${validPat}`,
      },
    });

    const res = await getAuditLogs(req, {
      params: Promise.resolve({ orgId: testOrgId }),
    });

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.logs).toBeDefined();
    expect(data.pagination).toBeDefined();
    expect(data.logs.length).toBe(1);
    expect(data.logs[0].action).toBe("repo.activated");
  });

  it("GET /api/orgs/[orgId]/ai-actions successfully accepts PAT with viewer role", async () => {
    const mockAiActionRows = [
      {
        id: "act-1111-uuid",
        orgId: testOrgId,
        repoId: "repo-1111-uuid",
        actionType: "pr_review",
        githubNumber: 101,
        githubUrl: "https://github.com/devorbit/core-engine/pull/101",
        summary: "PR review analysis completed without security findings.",
        status: "completed",
        createdAt: new Date(),
        repoName: "devorbit/core-engine",
      },
    ];

    dbSelectSpy = spyOn(db, "select").mockImplementation(((_fields?: any) => ({
      from: (table: any) => {
        if (table === personalAccessTokens || table?.name === "personal_access_tokens") {
          return {
            where: () => ({
              limit: async () => [mockPatRecord],
            }),
          };
        }
        if (table === users || table?.name === "users") {
          return {
            where: () => ({
              limit: async () => [mockUser],
            }),
          };
        }
        if (table === orgMemberships || table?.name === "org_memberships") {
          return {
            where: () => ({
              limit: async () => [{ orgId: testOrgId, role: "viewer" }],
            }),
          };
        }
        if (table === aiActions || table?.name === "ai_actions") {
          return {
            where: async () => [{ count: 1 }],
            innerJoin: () => ({
              where: () => ({
                orderBy: () => ({
                  limit: () => ({
                    offset: async () => mockAiActionRows,
                  }),
                }),
              }),
            }),
          };
        }
        return {
          where: () => ({
            limit: async () => [],
            orderBy: async () => [],
          }),
        };
      },
    })) as never);

    const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/ai-actions`, {
      headers: {
        authorization: `Bearer ${validPat}`,
      },
    });

    const res = await getAiActions(req, {
      params: Promise.resolve({ orgId: testOrgId }),
    });

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.actions).toBeDefined();
    expect(data.pagination).toBeDefined();
    expect(data.actions.length).toBe(1);
    expect(data.actions[0].actionType).toBe("pr_review");
  });

  it("rejects unauthenticated requests without PAT or session with 401 Unauthorized", async () => {
    const req = new NextRequest(`http://localhost:3000/api/orgs/${testOrgId}/repos`);
    const res = await getRepos(req, {
      params: Promise.resolve({ orgId: testOrgId }),
    });

    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error).toContain("Unauthorized");
  });
});
