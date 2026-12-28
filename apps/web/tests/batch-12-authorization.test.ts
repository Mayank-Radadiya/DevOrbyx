import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import { NextRequest } from "next/server";
import { client } from "@/db";
import { auth } from "@/lib/auth";
import { POST as dispatchApproval } from "@/app/api/internal/email/approval/route";
import {
  GET as listRuns,
  POST as createRun,
} from "@/app/api/orgs/[orgId]/repos/[repoId]/runs/route";
import { POST as answer } from "@/app/api/runs/[runId]/answer/route";
import { POST as resume } from "@/app/api/runs/[runId]/resume/route";
import { POST as takeover } from "@/app/api/runs/[runId]/takeover/route";
import { mockPostgresMethod } from "./setup/postgres-method";

const orgId = "10000000-0000-4000-8000-000000000001";
const otherOrgId = "10000000-0000-4000-8000-000000000002";
const repoId = "20000000-0000-4000-8000-000000000001";
const runId = "30000000-0000-4000-8000-000000000001";
const userId = "40000000-0000-4000-8000-000000000001";
const ownIssueId = "50000000-0000-4000-8000-000000000001";
const unrelatedIssueId = "50000000-0000-4000-8000-000000000002";
const secret = "batch-12-test-secret";
const originalSecret = process.env.INTERNAL_API_SECRET;

const signal = mock(async () => {});
const start = mock(async () => ({ workflowId: "fixture-workflow" }));
const sendEmail = mock(async () => ({ success: true }));
mock.module("@/lib/temporal", () => ({
  signalRunWorkflow: signal,
  startRunWorkflow: start,
  TERMINAL_RUN_STATUS_LIST: ["failed"],
  WorkflowIdReusePolicy: { WORKFLOW_ID_REUSE_POLICY_REJECT_DUPLICATE: 1 },
}));
mock.module("@/lib/audit-logger", () => ({ logAuditAction: async () => {} }));
mock.module("@/lib/rate-limit", () => ({ checkMultiRateLimit: async () => ({ allowed: true }) }));
mock.module("@/lib/notifications", () => ({ notifyTakeover: async () => {} }));
mock.module("@/lib/auth/magic-links", () => ({ generateMagicLinkToken: async () => "test-token" }));
mock.module("@/lib/email", () => ({ sendApprovalMagicLinkEmail: sendEmail }));

let membershipOrg: string;
let queries: string[];
let restoreDatabase: (() => void) | undefined;

function fixtureRows(sql: string, parameters: readonly unknown[]): unknown[][] {
  if (sql.includes('from "org_memberships"')) {
    return sql.includes('join "users"')
      ? [[userId, "owner@example.test", "owner", "owner"]]
      : [[membershipOrg, "owner"]];
  }
  if (sql.includes('from "repos"')) return [[repoId]];
  if (sql.includes('from "issues"')) {
    expect(sql).toContain('"issues"."repo_id"');
    expect(parameters[1]).toBe(repoId);
    return parameters[0] === ownIssueId ? [[ownIssueId]] : [];
  }
  if (sql.includes('from "runs"')) {
    if (sql.includes('select "repos"."org_id"')) return [[orgId]];
    if (sql.includes('join "repos"')) return parameters.includes(orgId) ? [[runId]] : [];
    if (sql.includes('"runs"."rejection_reason"') || sql.includes('"rejection_reason"')) {
      const issue =
        sql.includes('left join "issues"') && sql.includes('"issues"."repo_id"')
          ? null
          : unrelatedIssueId;
      return [[runId, "queued", issue, null, null, null, null, null, null, null, null]];
    }
    return [];
  }
  if (sql.startsWith('insert into "runs"')) return [[runId]];
  throw new Error(`Unexpected SQL in authorization test: ${sql}`);
}

beforeEach(() => {
  membershipOrg = orgId;
  queries = [];
  process.env.INTERNAL_API_SECRET = secret;
  spyOn(auth.api, "getSession").mockResolvedValue(null as never);
  restoreDatabase = mockPostgresMethod(client, "unsafe", ((
    sql: string,
    parameters: readonly unknown[] = []
  ) => {
    queries.push(sql);
    return {
      values: async () => fixtureRows(sql, parameters),
      then: (resolve: (rows: unknown[][]) => void) => resolve([]),
    };
  }) as unknown as typeof client.unsafe);
  signal.mockClear();
  start.mockClear();
  sendEmail.mockClear();
});

afterEach(() => {
  restoreDatabase?.();
  restoreDatabase = undefined;
  mock.restore();
  if (originalSecret === undefined) delete process.env.INTERNAL_API_SECRET;
  else process.env.INTERNAL_API_SECRET = originalSecret;
});

function signIn(org: string) {
  membershipOrg = org;
  const session = {
    user: { id: userId },
    session: { userId },
  };
  spyOn(auth.api, "getSession").mockResolvedValue(session as never);
}

const repoPath = `/api/orgs/${orgId}/repos/${repoId}/runs`;
const repoParams = { orgId, repoId };

function request(path: string, method: string, body?: object, headers?: HeadersInit) {
  return new NextRequest(`http://localhost${path}`, {
    method,
    headers,
    body: method === "POST" ? JSON.stringify(body ?? {}) : undefined,
  });
}

describe("Run handler authorization", () => {
  const handlers = [
    ["GET repository runs", listRuns, repoPath, "GET", repoParams, 403],
    ["POST repository runs", createRun, repoPath, "POST", repoParams, 403],
    ["POST answer", answer, `/api/runs/${runId}/answer`, "POST", { runId }, 404],
    ["POST resume", resume, `/api/runs/${runId}/resume`, "POST", { runId }, 404],
    ["POST takeover", takeover, `/api/runs/${runId}/takeover`, "POST", { runId }, 404],
  ] as const;

  for (const [label, handler, path, method, params, crossOrgStatus] of handlers) {
    test(`${label} rejects signed-out callers before querying records`, async () => {
      const response = await handler(request(path, method), { params: Promise.resolve(params) });
      expect(response.status).toBe(401);
      expect(queries).toEqual([]);
    });

    test(`${label} rejects members of another organization`, async () => {
      signIn(otherOrgId);
      const response = await handler(request(path, method), { params: Promise.resolve(params) });
      expect(response.status).toBe(crossOrgStatus);
      expect(start).not.toHaveBeenCalled();
      expect(signal).not.toHaveBeenCalled();
    });
  }

  test("run creation requires a supplied issue to belong to the target repository", async () => {
    signIn(orgId);
    const response = await createRun(
      request(repoPath, "POST", { title: "Fixture", issueId: unrelatedIssueId }),
      { params: Promise.resolve(repoParams) }
    );
    expect(response.status).toBe(404);
    expect(start).not.toHaveBeenCalled();
  });

  for (const issueId of [ownIssueId, undefined]) {
    test(`run creation accepts ${issueId ? "a repository issue" : "no issue"}`, async () => {
      signIn(orgId);
      const response = await createRun(request(repoPath, "POST", { title: "Fixture", issueId }), {
        params: Promise.resolve(repoParams),
      });
      expect(response.status).toBe(201);
      expect(start).toHaveBeenCalledTimes(1);
    });
  }

  test("run listing omits issue identifiers outside the repository on existing records", async () => {
    signIn(orgId);
    const response = await listRuns(request(repoPath, "GET"), {
      params: Promise.resolve(repoParams),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ runs: [{ id: runId, issueId: null }] });
  });
});

describe("Approval email worker authorization", () => {
  function emailRequest(targetOrg: string, credential?: string) {
    const headers = credential ? { "x-internal-secret": credential } : undefined;
    return request("/api/internal/email/approval", "POST", { orgId: targetOrg, runId }, headers);
  }

  for (const credential of [undefined, "wrong-approval-secret"]) {
    test(`rejects a ${credential ? "wrong" : "missing"} secret`, async () => {
      const response = await dispatchApproval(emailRequest(orgId, credential));
      expect(response.status).toBe(401);
      expect(queries).toEqual([]);
      expect(sendEmail).not.toHaveBeenCalled();
    });
  }

  test("requires the run to belong to the recipient organization", async () => {
    const response = await dispatchApproval(emailRequest(otherOrgId, secret));
    expect(response.status).toBe(404);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  test("dispatches to the recipient organization for a matching run", async () => {
    const response = await dispatchApproval(emailRequest(orgId, secret));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "sent", recipientCount: 1 });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });
});
