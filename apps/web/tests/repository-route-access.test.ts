import { beforeEach, describe, expect, it, mock } from "bun:test";
import { NextRequest, NextResponse } from "next/server";
import type { SQL } from "drizzle-orm";
import { PgDialect, QueryBuilder } from "drizzle-orm/pg-core";
import * as schema from "@devorbyx/db/schema";
import { extractClientIp } from "@/lib/rate-limit";
import type { DispatchCiFixResult } from "@/lib/ci/ci-fix-service";

const orgId = "b2222222-2222-2222-2222-222222222222";
const otherOrgId = "e5555555-5555-5555-5555-555555555555";
const repoId = "c3333333-3333-3333-3333-333333333333";
const issueId = "d4444444-4444-4444-4444-444444444444";
const userId = "a1111111-1111-1111-1111-111111111111";
const params = { orgId, repoId, issueId, id: issueId, taskId: issueId, sessionId: issueId };
const allowedIp = "192.0.2.5";
const blockedIp = "203.0.113.5";
const repoRow = { id: repoId, repoId, orgId, isActive: true, isPrivate: false, repoActive: true };
const readClientIp = extractClientIp;

let signedIn = false;
let memberOrgId = otherOrgId;
let cachedMemberOrgId: string | undefined;
let cidrs: string[] = [];
let allowlistUnavailable = false;
let membershipUnavailable = false;
let lookupRows: unknown[] = [];
let repoJoin: SQL | undefined;
let assignmentCondition: SQL | undefined;
let assignmentAvailable = false;
let assignment: string | null = null;
let runPending = false;
let runDeletionFails = false;
let workflowPersistenceFails = false;

class RunWorkflowNotDispatchedError extends Error {}

const limit = mock(async () => lookupRows);
const select = mock((_fields: Record<string, unknown>) => ({
  from: (table: unknown) => ({
    innerJoin: (_table: unknown, on: SQL) => {
      repoJoin = on;
      return { where: () => ({ limit }) };
    },
    where: (condition: SQL) => {
      if (table === schema.ipAllowlists && allowlistUnavailable) {
        throw new Error("Allowlist read unavailable");
      }
      if (table === schema.orgMemberships) {
        if (membershipUnavailable) throw new Error("Membership read unavailable");
        const query = new PgDialect().sqlToQuery(condition);
        const scopesToOwningOrg = query.params.includes(orgId);
        return {
          limit: async () =>
            !scopesToOwningOrg || memberOrgId === orgId
              ? [{ membershipId: "fixture-membership", orgId: memberOrgId, role: "maintainer" }]
              : [],
        };
      }
      return {
        limit,
        orderBy: () => ({ limit }),
        getSQL: () =>
          new QueryBuilder()
            .select({ id: schema.repos.id })
            .from(schema.repos)
            .where(condition)
            .getSQL(),
      };
    },
  }),
}));
const startRunWorkflow = mock(async () => ({ workflowId: "fixture-workflow" }));
const dispatchCiFix = mock(async (): Promise<DispatchCiFixResult> => ({
  success: true,
  runId: "fixture-run",
}));

mock.module("@/db", () => ({
  ...schema,
  db: {
    select,
    update: (table: unknown) => ({
      set: (values: { assigneeUserId: string | null }) => ({
        where: (condition: SQL) => {
          if (table === schema.runs) {
            return {
              returning: async () => {
                if (workflowPersistenceFails) throw new Error("Workflow persistence failed");
                return runPending ? [{ id: "fixture-run" }] : [];
              },
            };
          }
          if (table !== schema.issues) return Promise.resolve([]);
          if (values.assigneeUserId === null) {
            assignment = null;
            return Promise.resolve([]);
          }
          assignmentCondition = condition;
          return {
            returning: async () => {
              if (!assignmentAvailable || assignment !== null) return [];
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
      where: () => ({
        returning: async () => {
          if (runDeletionFails) throw new Error("Run deletion failed");
          if (!runPending) return [];
          runPending = false;
          return [{ id: "fixture-run" }];
        },
      }),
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
  getCache: async (key: string) => {
    if (key === `org:${orgId}:ips`) return allowlistUnavailable ? null : cidrs;
    if (key === `user:${userId}:memberships` && cachedMemberOrgId) {
      return [{ orgId: cachedMemberOrgId, role: "maintainer" }];
    }
    return null;
  },
  invalidateCache: async () => {},
  setCache: async () => {},
}));
mock.module("@/lib/ci/ci-fix-service", () => ({ dispatchCiFix }));
mock.module("@/lib/temporal", () => ({
  TERMINAL_RUN_STATUS_LIST: ["merged", "failed"],
  WorkflowIdReusePolicy: { WORKFLOW_ID_REUSE_POLICY_REJECT_DUPLICATE: 1 },
  startRunWorkflow,
  RunWorkflowNotDispatchedError,
  startAutoFixWorkflow: startRunWorkflow,
  startRepoIngestionWorkflow: startRunWorkflow,
  startRepositoryIngestionWorkflow: startRunWorkflow,
  startGenerateDocsWorkflow: startRunWorkflow,
  signalRunWorkflow: async () => {
    throw new Error("Unexpected workflow signal");
  },
}));
mock.module("@/lib/audit-logger", () => ({ logAuditAction: async () => {} }));
mock.module("@/lib/rate-limit", () => ({
  extractClientIp: readClientIp,
  checkMultiRateLimit: async () => ({ allowed: true }),
  createRateLimitResponse: () => new Response(null, { status: 429 }),
}));
mock.module("@/lib/chat/rag", () => ({ fetchRagContext: async () => [] }));
mock.module("@/lib/ai/vector-search", () => ({ findRelevantCode: async () => [] }));
mock.module("@/lib/byok-client", () => ({ getByokKey: async () => undefined }));
mock.module("@/lib/github/config-pr", () => ({
  createConfigPullRequest: async () => ({
    prNumber: 1,
    branch: "fixture",
    prUrl: "https://example.test/pr/1",
  }),
}));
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
const { GET: provenance } = await import("@/app/api/repos/[repoId]/provenance/route");
const { POST: configure } = await import("@/app/api/repos/[repoId]/settings/config/route");
const { POST: answer } = await import("@/app/api/runs/[runId]/answer/route");
const { POST: resume } = await import("@/app/api/runs/[runId]/resume/route");
const { POST: takeover } = await import("@/app/api/runs/[runId]/takeover/route");

function request(method = "POST", ip = allowedIp, path = "/fixture?file=index.ts&line=1") {
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers: { "content-type": "application/json", "x-forwarded-for": ip },
    ...(method === "POST" ? { body: "{}" } : {}),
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
  ["POST", `/api/ci-failures/${issueId}/fix`, ciFix, 201],
  ["POST", `/api/repos/${repoId}/ask`, ask, 400],
  ["POST", `/api/repos/${repoId}/docs/generate`, generateDocs, 202],
  ["POST", `/api/repos/${repoId}/ingest`, ingest, 202],
  ["POST", `/api/repos/${repoId}/issues/${issueId}/plan`, aliasPlan, 409],
  ["POST", `/api/repos/${repoId}/settings/config`, configure, 201],
  ["GET", `/api/repos/${repoId}/provenance?file=index.ts&line=1`, provenance, 422],
  ["POST", `/api/runs/${issueId}/answer`, answer, 409],
  ["POST", `/api/runs/${issueId}/resume`, resume, 409],
  ["POST", `/api/runs/${issueId}/takeover`, takeover, 400],
] as const;

function aliasContext(path: string) {
  const routeParams: Record<string, string> = path.startsWith("/api/ci-failures/")
    ? { id: issueId }
    : path.startsWith("/api/runs/")
      ? { runId: issueId }
      : { repoId, issueId };
  return { params: Promise.resolve(routeParams) };
}

beforeEach(() => {
  signedIn = false;
  memberOrgId = otherOrgId;
  cachedMemberOrgId = undefined;
  cidrs = [];
  allowlistUnavailable = false;
  membershipUnavailable = false;
  lookupRows = [];
  repoJoin = undefined;
  assignmentCondition = undefined;
  assignmentAvailable = false;
  assignment = null;
  runPending = false;
  runDeletionFails = false;
  workflowPersistenceFails = false;
  limit.mockReset();
  limit.mockImplementation(async () => lookupRows);
  select.mockClear();
  startRunWorkflow.mockClear();
  dispatchCiFix.mockClear();
  incrementChatUsage.mockClear();
});

describe("repository and issue route authorization", () => {
  for (const [method, name, handler] of orgRoutes) {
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
      expect(select).toHaveBeenCalledTimes(1);
      expect(select).toHaveBeenCalledWith({
        orgId: schema.orgMemberships.orgId,
        role: schema.orgMemberships.role,
      });
    });
  }

  for (const [method, path, handler] of recordRoutes) {
    it(`${method} ${path} requires sign-in before data access`, async () => {
      const res = await handler(request(method, blockedIp, path), aliasContext(path));
      expect(res.status).toBe(401);
      expect(select).not.toHaveBeenCalled();
    });

    it(`${method} ${path} conceals resource existence from non-members`, async () => {
      signedIn = true;
      cidrs = ["192.0.2.0/24"];
      const context = aliasContext(path);

      const missing = await handler(request(method, blockedIp, path), context);
      lookupRows = [repoRow];
      const inaccessible = await handler(request(method, blockedIp, path), context);

      expect(missing.status).toBe(404);
      expect(inaccessible.status).toBe(404);
      expect(await inaccessible.json()).toEqual(await missing.json());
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
    limit.mockResolvedValueOnce([repoRow]);
    limit.mockResolvedValueOnce([{ id: "fixture-run", status: "executing" }]);

    const res = await claim(request(), { params: Promise.resolve(params) });

    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "An active run is already in progress for this issue",
    });
  });

  it("requires the assignment update to match an open, unassigned issue", async () => {
    signedIn = true;
    limit.mockResolvedValueOnce([repoRow]);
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

  function prepareClaim() {
    signedIn = true;
    assignmentAvailable = true;
    limit.mockResolvedValueOnce([repoRow]);
    limit.mockResolvedValueOnce([]);
    limit.mockResolvedValueOnce([{ githubUsername: "contributor" }]);
  }

  it("allows one of two racing claims to create a run and start its workflow", async () => {
    signedIn = true;
    assignmentAvailable = true;
    limit.mockResolvedValueOnce([repoRow]);
    limit.mockResolvedValueOnce([repoRow]);
    limit.mockResolvedValueOnce([]);
    limit.mockResolvedValueOnce([]);
    limit.mockResolvedValueOnce([{ githubUsername: "contributor" }]);
    limit.mockResolvedValueOnce([{ githubUsername: "contributor" }]);

    const responses = await Promise.all([
      claim(request(), { params: Promise.resolve(params) }),
      claim(request(), { params: Promise.resolve(params) }),
    ]);

    expect(responses.map((response) => response.status).sort()).toEqual([201, 409]);
    expect(startRunWorkflow).toHaveBeenCalledTimes(1);
    expect(runPending).toBe(true);
    expect(assignment).toBe(userId);
  });

  it("releases the issue assignment when the workflow request was never dispatched", async () => {
    prepareClaim();
    startRunWorkflow.mockRejectedValueOnce(new RunWorkflowNotDispatchedError());

    const response = await claim(request(), { params: Promise.resolve(params) });

    expect(response.status).toBe(503);
    expect(runPending).toBe(false);
    expect(assignment).toBeNull();
  });

  it("keeps the assignment when deleting an undispatched run fails", async () => {
    prepareClaim();
    runDeletionFails = true;
    startRunWorkflow.mockRejectedValueOnce(new RunWorkflowNotDispatchedError());

    const response = await claim(request(), { params: Promise.resolve(params) });

    expect(response.status).toBe(500);
    expect(runPending).toBe(true);
    expect(assignment).toBe(userId);
  });

  it("keeps the run and assignment when workflow start times out", async () => {
    prepareClaim();
    startRunWorkflow.mockRejectedValueOnce(new Error("Workflow start deadline exceeded"));

    const response = await claim(request(), { params: Promise.resolve(params) });

    expect(runPending).toBe(true);
    expect(assignment).toBe(userId);
    expect(response.status).toBe(503);
  });

  it("keeps the run and assignment when persisting the started workflow fails", async () => {
    prepareClaim();
    workflowPersistenceFails = true;

    const response = await claim(request(), { params: Promise.resolve(params) });

    expect(startRunWorkflow).toHaveBeenCalledTimes(1);
    expect(runPending).toBe(true);
    expect(assignment).toBe(userId);
    expect(response.status).toBe(500);
  });
});

describe("organization IP allowlists on API aliases", () => {
  beforeEach(() => {
    signedIn = true;
    memberOrgId = orgId;
    cidrs = ["192.0.2.0/24"];
    lookupRows = [repoRow];
  });

  for (const [method, path, handler, allowedStatus] of recordRoutes) {
    it(`${method} ${path} denies a member outside the allowlist`, async () => {
      const res = await handler(request(method, blockedIp, path), aliasContext(path));

      expect(res.status).toBe(403);
      expect(startRunWorkflow).not.toHaveBeenCalled();
      expect(dispatchCiFix).not.toHaveBeenCalled();
    });

    it(`${method} ${path} accepts a member IP inside the allowlist`, async () => {
      const res = await handler(request(method, allowedIp, path), aliasContext(path));

      expect(res.status).toBe(allowedStatus);
    });
  }

  it("fails closed when the organization's allowlist cannot be read", async () => {
    allowlistUnavailable = true;
    const res = await ask(request(), { params: Promise.resolve({ repoId }) });
    expect(res.status).toBe(403);
  });

  describe("public issue claims", () => {
    beforeEach(() => {
      assignmentAvailable = true;
      limit.mockResolvedValueOnce([repoRow]);
      limit.mockResolvedValueOnce([]);
      limit.mockResolvedValueOnce([{ githubUsername: "contributor" }]);
    });

    for (const [actor, actorOrgId, ip, status] of [
      ["external contributor", otherOrgId, blockedIp, 201],
      ["org member with an allowed IP", orgId, allowedIp, 201],
      ["org member with a blocked IP", orgId, blockedIp, 403],
    ] as const) {
      it(`returns ${status} for an ${actor}`, async () => {
        memberOrgId = actorOrgId;
        const res = await claim(request("POST", ip, `/api/claim/${issueId}`), {
          params: Promise.resolve(params),
        });
        expect(res.status).toBe(status);
        expect(assignment).toBe(status === 201 ? userId : null);
      });
    }

    it("denies the claim if the actor's membership cannot be determined", async () => {
      membershipUnavailable = true;
      const res = await claim(request("POST", blockedIp, `/api/claim/${issueId}`), {
        params: Promise.resolve(params),
      });
      expect(res.status).toBe(403);
      expect(assignment).toBeNull();
    });

    it("enforces the allowlist even when the cached memberships predate the actor joining", async () => {
      cachedMemberOrgId = otherOrgId;
      const res = await claim(request("POST", blockedIp, `/api/claim/${issueId}`), {
        params: Promise.resolve(params),
      });
      expect(res.status).toBe(403);
      expect(assignment).toBeNull();
    });
  });
});
