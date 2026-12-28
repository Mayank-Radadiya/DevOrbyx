import { beforeEach, describe, expect, it, mock } from "bun:test";
import { NextRequest, NextResponse } from "next/server";
import type { SQL } from "drizzle-orm";
import { PgDialect, QueryBuilder } from "drizzle-orm/pg-core";
import * as schema from "@devorbyx/db/schema";

const orgId = "b2222222-2222-2222-2222-222222222222";
const otherOrgId = "e5555555-5555-5555-5555-555555555555";
const repoId = "c3333333-3333-3333-3333-333333333333";
const issueId = "d4444444-4444-4444-4444-444444444444";
const userId = "a1111111-1111-1111-1111-111111111111";
const params = { orgId, repoId, issueId, id: issueId, taskId: issueId, sessionId: issueId };

let signedIn = false;
let memberOrgId = otherOrgId;
let lookupRows: unknown[] = [];
let repoJoin: SQL | undefined;
let assignmentCondition: SQL | undefined;
let assignmentAvailable = false;
let assignment: string | null = null;
let runPending = false;

const limit = mock(async () => lookupRows);
const select = mock(() => ({
  from: () => ({
    innerJoin: (_table: unknown, on: SQL) => {
      repoJoin = on;
      return { where: () => ({ limit }) };
    },
    where: (condition: SQL) => ({
      limit,
      orderBy: () => ({ limit }),
      getSQL: () =>
        new QueryBuilder()
          .select({ id: schema.repos.id })
          .from(schema.repos)
          .where(condition)
          .getSQL(),
    }),
  }),
}));
const startRunWorkflow = mock(async () => {
  throw new Error("Unexpected workflow dispatch");
});
const dispatchCiFix = mock(async () => {
  throw new Error("Unexpected CI fix dispatch");
});

mock.module("@/db", () => ({
  ...schema,
  db: {
    select,
    update: () => ({
      set: (values: { assigneeUserId: string | null }) => ({
        where: (condition: SQL) => {
          if (values.assigneeUserId === null) {
            assignment = null;
            return Promise.resolve([]);
          }
          assignmentCondition = condition;
          return {
            returning: async () => {
              if (!assignmentAvailable) return [];
              assignment = values.assigneeUserId;
              return [{ id: issueId }];
            },
          };
        },
      }),
    }),
    insert: () => ({
      values: () => ({
        returning: async () => {
          runPending = true;
          return [{ id: "fixture-run" }];
        },
      }),
    }),
    delete: () => ({
      where: async () => {
        runPending = false;
      },
    }),
  },
}));
mock.module("@/lib/auth-utils", () => {
  class UnauthorizedError extends Error {}
  return {
    UnauthorizedError,
    createUnauthorizedResponse: (error: string) => NextResponse.json({ error }, { status: 401 }),
    getServerSession: async () => (signedIn ? { user: { id: userId } } : null),
    requireUser: async () => {
      if (!signedIn) throw new UnauthorizedError("Sign-in required");
      return { user: { id: userId }, session: {} };
    },
  };
});
mock.module("@/lib/redis-cache", () => ({
  getCache: async () => [{ orgId: memberOrgId, role: "maintainer" }],
  invalidateCache: async () => {},
  setCache: async () => {},
}));
mock.module("@/lib/ci/ci-fix-service", () => ({ dispatchCiFix }));
mock.module("@/lib/temporal", () => ({
  TERMINAL_RUN_STATUS_LIST: ["merged", "failed"],
  WorkflowIdReusePolicy: { WORKFLOW_ID_REUSE_POLICY_REJECT_DUPLICATE: 1 },
  startRunWorkflow,
  startAutoFixWorkflow: startRunWorkflow,
  startRepoIngestionWorkflow: startRunWorkflow,
  startRepositoryIngestionWorkflow: startRunWorkflow,
  startGenerateDocsWorkflow: startRunWorkflow,
}));
mock.module("@/lib/audit-logger", () => ({ logAuditAction: async () => {} }));
mock.module("@/lib/rate-limit", () => ({
  checkMultiRateLimit: async () => ({ allowed: true }),
  createRateLimitResponse: () => new Response(null, { status: 429 }),
}));
mock.module("@/lib/chat/rag", () => ({ fetchRagContext: async () => [] }));
mock.module("@/lib/ai/vector-search", () => ({ findRelevantCode: async () => [] }));
mock.module("@/lib/byok-client", () => ({ getByokKey: async () => undefined }));
const incrementChatUsage = mock(async () => {});
mock.module("@/lib/billing/usage", () => ({
  checkAndIncrementUsage: incrementChatUsage,
  UsageLimitExceededError: class extends Error {},
}));

const { POST: ciFix } = await import("@/app/api/ci-failures/[id]/fix/route");
const { POST: claim } = await import("@/app/api/claim/[issueId]/route");
const { GET: orgIssues } = await import("@/app/api/orgs/[orgId]/issues/route");
const { POST: chat } = await import("@/app/api/orgs/[orgId]/repos/[repoId]/chat/route");
const { GET: chatSession, DELETE: deleteChatSession } =
  await import("@/app/api/orgs/[orgId]/repos/[repoId]/chat/sessions/[sessionId]/route");
const { GET: chatSessions, POST: createChatSession } =
  await import("@/app/api/orgs/[orgId]/repos/[repoId]/chat/sessions/route");
const { GET: indexStatus, POST: indexRepo } =
  await import("@/app/api/orgs/[orgId]/repos/[repoId]/index/route");
const { POST: plan } =
  await import("@/app/api/orgs/[orgId]/repos/[repoId]/issues/[issueId]/plan/route");
const { GET: repoIssues } = await import("@/app/api/orgs/[orgId]/repos/[repoId]/issues/route");
const { POST: retryRemediation } =
  await import("@/app/api/orgs/[orgId]/repos/[repoId]/remediations/[taskId]/retry/route");
const { GET: remediations, POST: createRemediation } =
  await import("@/app/api/orgs/[orgId]/repos/[repoId]/remediations/route");
const { POST: ask } = await import("@/app/api/repos/[repoId]/ask/route");
const { POST: generateDocs } = await import("@/app/api/repos/[repoId]/docs/generate/route");
const { POST: ingest } = await import("@/app/api/repos/[repoId]/ingest/route");
const { POST: aliasPlan } = await import("@/app/api/repos/[repoId]/issues/[issueId]/plan/route");

function request(method = "POST") {
  return new NextRequest("http://localhost/fixture", {
    method,
    ...(method === "POST" ? { body: "{}", headers: { "content-type": "application/json" } } : {}),
  });
}

const orgRoutes = [
  ["GET", "org issues", orgIssues],
  ["POST", "repo chat", chat],
  ["GET", "chat session", chatSession],
  ["DELETE", "chat session", deleteChatSession],
  ["GET", "chat sessions", chatSessions],
  ["POST", "chat sessions", createChatSession],
  ["GET", "repo index", indexStatus],
  ["POST", "repo index", indexRepo],
  ["POST", "issue plan", plan],
  ["GET", "repo issues", repoIssues],
  ["POST", "remediation retry", retryRemediation],
  ["GET", "remediations", remediations],
  ["POST", "remediations", createRemediation],
] as const;

const recordRoutes = [
  ["POST", "CI fix", ciFix, 404],
  ["POST", "repo ask", ask, 404],
  ["POST", "repo docs", generateDocs, 403],
  ["POST", "repo ingest", ingest, 403],
  ["POST", "issue plan alias", aliasPlan, 404],
] as const;

beforeEach(() => {
  signedIn = false;
  memberOrgId = otherOrgId;
  lookupRows = [];
  repoJoin = undefined;
  assignmentCondition = undefined;
  assignmentAvailable = false;
  assignment = null;
  runPending = false;
  limit.mockClear();
  select.mockClear();
  startRunWorkflow.mockClear();
  dispatchCiFix.mockClear();
  incrementChatUsage.mockClear();
});

describe("repository and issue route authorization", () => {
  for (const [method, name, handler] of [...orgRoutes, ...recordRoutes]) {
    it(`${method} ${name} requires sign-in before data access`, async () => {
      const res = await handler(request(method), { params: Promise.resolve(params) });
      expect(res.status).toBe(401);
      expect(select).not.toHaveBeenCalled();
    });
  }

  for (const [method, name, handler] of orgRoutes) {
    it(`${method} ${name} denies members of another org`, async () => {
      signedIn = true;
      const res = await handler(request(method), { params: Promise.resolve(params) });
      expect(res.status).toBe(403);
      expect(select).not.toHaveBeenCalled();
    });
  }

  for (const [method, name, handler, denialStatus] of recordRoutes) {
    it(`${method} ${name} denies access to records outside the caller's org`, async () => {
      signedIn = true;
      lookupRows = [{ id: repoId, orgId, isActive: true, repoActive: true }];
      const res = await handler(request(method), {
        params: Promise.resolve({ repoId, id: issueId, issueId }),
      });
      expect(res.status).toBe(denialStatus);
      expect(startRunWorkflow).not.toHaveBeenCalled();
      expect(dispatchCiFix).not.toHaveBeenCalled();
    });
  }

  it("requires plan lookups to join the issue to its owning repository", async () => {
    signedIn = true;
    memberOrgId = orgId;

    const res = await plan(request(), { params: Promise.resolve(params) });

    expect(res.status).toBe(404);
    expect(repoJoin).toBeDefined();
    expect(new PgDialect().sqlToQuery(repoJoin!).sql).toContain(
      '"issues"."repo_id" = "repos"."id"'
    );
  });

  it("checks session ownership before charging for chat", async () => {
    signedIn = true;
    memberOrgId = orgId;
    limit.mockResolvedValueOnce([{ id: repoId, isActive: true }]);
    const req = new NextRequest("http://localhost/fixture", {
      method: "POST",
      body: JSON.stringify({
        sessionId: params.sessionId,
        messages: [{ role: "user", content: "fixture" }],
      }),
    });

    const res = await chat(req, { params: Promise.resolve(params) });

    expect(res.status).toBe(404);
    expect(incrementChatUsage).not.toHaveBeenCalled();
  });

  it("requires sign-in to claim an issue", async () => {
    const res = await claim(request(), { params: Promise.resolve(params) });
    expect(res.status).toBe(401);
    expect(select).not.toHaveBeenCalled();
  });

  it("returns the same response for a private issue and a missing issue", async () => {
    signedIn = true;
    limit.mockResolvedValueOnce([{ isPrivate: true, isActive: true }]);

    const privateIssue = await claim(request(), { params: Promise.resolve(params) });
    const missingIssue = await claim(request(), { params: Promise.resolve(params) });

    expect(privateIssue.status).toBe(404);
    expect(missingIssue.status).toBe(404);
    expect(await privateIssue.json()).toEqual(await missingIssue.json());
  });

  it("limits claim conflict responses to a generic message", async () => {
    signedIn = true;
    limit.mockResolvedValueOnce([{ isPrivate: false, isActive: true }]);
    limit.mockResolvedValueOnce([{ id: "fixture-run", status: "executing" }]);

    const res = await claim(request(), { params: Promise.resolve(params) });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "An active run is already in progress for this issue",
    });
  });

  it("requires the assignment update to match an open, unassigned issue", async () => {
    signedIn = true;
    limit.mockResolvedValueOnce([{ isPrivate: false, isActive: true }]);
    limit.mockResolvedValueOnce([]);
    limit.mockResolvedValueOnce([{ githubUsername: "contributor" }]);

    const res = await claim(request(), { params: Promise.resolve(params) });

    expect(assignmentCondition).toBeDefined();
    const query = new PgDialect().sqlToQuery(assignmentCondition!);
    expect(query.sql).toContain('"issues"."state" =');
    expect(query.params).toContain("open");
    expect(query.sql).toContain('"issues"."assignee_github_username" is null');
    expect(query.sql).toContain('"issues"."assignee_user_id" is null');
    expect(res.status).toBe(409);
    expect(runPending).toBe(false);
  });

  it("releases the issue assignment when a new run fails to start", async () => {
    signedIn = true;
    assignmentAvailable = true;
    limit.mockResolvedValueOnce([{ isPrivate: false, isActive: true }]);
    limit.mockResolvedValueOnce([]);
    limit.mockResolvedValueOnce([{ githubUsername: "contributor" }]);
    startRunWorkflow.mockRejectedValueOnce(new Error("Workflow service unavailable"));

    await expect(claim(request(), { params: Promise.resolve(params) })).rejects.toThrow(
      "Workflow service unavailable"
    );
    expect(runPending).toBe(false);
    expect(assignment).toBeNull();
  });
});
