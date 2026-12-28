import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from "bun:test";
import type { AnyPgTable } from "drizzle-orm/pg-core";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { jwtVerify } from "jose";
import { NextRequest } from "next/server";
import { agentEventLogs, db, issues, orgMemberships, runs, type OrgRole } from "@/db";
import { auth } from "@/lib/auth";
import { POST as approve } from "@/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/approve/route";
import { POST as cancel } from "@/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/cancel/route";
import { GET as events } from "@/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/events/route";
import { POST as token } from "@/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/events/token/route";
import { POST as edit } from "@/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/plan/edit/route";
import { POST as regenerate } from "@/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/plan/regenerate/route";
import { POST as reject } from "@/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/reject/route";
import { POST as rerun } from "@/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/rerun/route";
import { POST as resolve } from "@/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/resolve-conflict/route";
import { POST as resumeBudget } from "@/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/resume-budget/route";
import { POST as retry } from "@/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/retry-tests/route";
import { GET as run } from "@/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/route";
import { POST as takeover } from "@/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/takeover/route";
import { POST as standaloneTakeover } from "@/app/api/runs/[runId]/takeover/route";

const orgId = "11111111-1111-4111-8111-111111111111";
const otherOrgId = "22222222-2222-4222-8222-222222222222";
const repoId = "33333333-3333-4333-8333-333333333333";
const otherRepoId = "44444444-4444-4444-8444-444444444444";
const runId = "55555555-5555-4555-8555-555555555555";
const issueId = "66666666-6666-4666-8666-666666666666";
const userId = "77777777-7777-4777-8777-777777777777";

const signal = mock(async () => {});
const start = mock(async () => ({ workflowId: "test-workflow" }));
mock.module("@/lib/temporal", () => ({
  signalRunWorkflow: signal,
  startRunWorkflow: start,
  cancelRunWorkflow: mock(async () => {}),
}));
mock.module("@/lib/notifications", () => ({
  notifyTakeover: mock(async () => ({ count: 0, summary: "", actionUrl: "" })),
}));
mock.module("@/lib/audit-logger", () => ({ logAuditAction: mock(async () => {}) }));
mock.module("@/lib/litellm-admin", () => ({ provisionOrgKey: mock(async () => {}) }));
mock.module("@/lib/rate-limit", () => ({
  checkMultiRateLimit: mock(async () => ({ allowed: true })),
  createRateLimitResponse: mock(() => new Response(null, { status: 429 })),
}));

const routes = [
  ["approve", "POST", approve],
  ["cancel", "POST", cancel],
  ["events", "GET", events],
  ["events/token", "POST", token],
  ["plan/edit", "POST", edit],
  ["plan/regenerate", "POST", regenerate],
  ["reject", "POST", reject],
  ["rerun", "POST", rerun],
  ["resolve-conflict", "POST", resolve],
  ["resume-budget", "POST", resumeBudget],
  ["retry-tests", "POST", retry],
  ["", "GET", run],
  ["takeover", "POST", takeover],
] as const;

const dialect = new PgDialect();
let signedIn: boolean;
let membership: { orgId: string; role: OrgRole };
let status: string;
let issueRepoId: string;
const ownRun = {
  id: runId,
  branchName: "test-branch",
  temporalWorkflowId: "test-workflow",
  orgId,
  repoId,
  issueId,
  triggeredByUserId: userId,
};

const runRoutes = [
  ["", "GET", run, {}],
  ["events", "GET", events, {}],
  ["events/token", "POST", token, {}],
  ["plan/edit", "POST", edit, { instruction: "Update the plan" }],
  ["plan/regenerate", "POST", regenerate, {}],
  ["approve", "POST", approve, { approved: true, userId }],
  ["reject", "POST", reject, {}],
] as const;

function eventRow(
  scope: { runId: string; orgId: string | null; repoId: string | null },
  id: string
) {
  return {
    ...scope,
    id,
    timestamp: new Date(),
    eventType: "run_status",
    summaryText: id,
    actorId: null,
    costDelta: 0,
  };
}

function fixtureSelect(table: AnyPgTable, filter: SQL) {
  const values = dialect.sqlToQuery(filter).params;
  if (table === orgMemberships && values.includes(userId)) return [membership];
  if (table === runs && values.includes(runId)) {
    if (values.some((value) => value === otherOrgId || value === otherRepoId)) return [];
    return [{ ...ownRun, status }];
  }
  if (table === agentEventLogs) {
    return [
      eventRow({ runId, orgId, repoId }, "correct scope"),
      eventRow({ runId, orgId: otherOrgId, repoId }, "other org"),
      eventRow({ runId, orgId, repoId: otherRepoId }, "other repo"),
      eventRow({ runId, orgId: null, repoId: null }, "missing scope"),
    ].filter(
      (row) =>
        values[0] === row.runId &&
        (values[1] === undefined || values[1] === row.orgId) &&
        (values[2] === undefined || values[2] === row.repoId)
    );
  }
  if (table === issues && values.includes(issueId)) {
    if (values[1] !== undefined && values[1] !== issueRepoId) return [];
    return [{ id: issueId, title: "Fixture issue", body: "", repoId: issueRepoId }];
  }
  return [];
}

type Handler = typeof run;

function call(
  handler: Handler,
  method: string,
  path: string,
  params: Record<string, string> = { orgId, repoId, runId },
  body = {}
) {
  const request = new NextRequest(`http://localhost/api/${path}`, {
    method,
    ...(method === "POST" && {
      body: JSON.stringify(body),
      headers: { "content-type": "application/json" },
    }),
  });
  return handler(request, { params: Promise.resolve(params) });
}

function routePath(suffix: string) {
  const base = `orgs/${orgId}/repos/${repoId}/runs/${runId}`;
  return suffix ? `${base}/${suffix}` : base;
}

beforeEach(() => {
  signedIn = false;
  membership = { orgId: otherOrgId, role: "owner" };
  status = "paused_budget_exceeded";
  issueRepoId = repoId;
  signal.mockClear();
  start.mockClear();

  spyOn(auth.api, "getSession").mockImplementation((async () =>
    signedIn ? { user: { id: userId }, session: { userId } } : null) as typeof auth.api.getSession);
  spyOn(db, "select").mockImplementation((() => ({
    from: (table: AnyPgTable) => {
      const where = (filter: SQL) => {
        const result = { limit: async () => fixtureSelect(table, filter), orderBy: () => result };
        return result;
      };
      return { where, innerJoin: () => ({ where }) };
    },
  })) as unknown as typeof db.select);
  spyOn(db, "update").mockImplementation((() => ({
    set: () => ({ where: () => ({ returning: async () => [{ id: runId }] }) }),
  })) as unknown as typeof db.update);
  spyOn(db, "insert").mockImplementation((() => ({
    values: () => ({ returning: async () => [{ id: runId }] }),
  })) as unknown as typeof db.insert);
  spyOn(globalThis, "fetch").mockResolvedValue(new Response(null, { status: 204 }));
});

afterEach(() => mock.restore());

describe("Organization run handlers", () => {
  for (const [suffix, method, handler] of routes) {
    test(`${method} ${suffix || "run"} requires sign-in`, async () => {
      expect((await call(handler, method, routePath(suffix))).status).toBe(401);
    });

    test(`${method} ${suffix || "run"} requires membership in the target organization`, async () => {
      signedIn = true;
      expect((await call(handler, method, routePath(suffix))).status).toBe(403);
    });
  }

  for (const [suffix, handler] of [
    ["cancel", cancel],
    ["takeover", takeover],
  ] as const) {
    test(`${suffix} performs no unauthenticated sandbox teardown`, async () => {
      signedIn = true;
      membership = { orgId, role: "maintainer" };
      const previous = process.env.INTERNAL_API_SECRET;
      delete process.env.INTERNAL_API_SECRET;
      try {
        const response = await call(handler, "POST", routePath(suffix));
        expect(response.status).toBe(200);
        expect(globalThis.fetch).not.toHaveBeenCalled();
      } finally {
        if (previous !== undefined) process.env.INTERNAL_API_SECRET = previous;
      }
    });
  }

  test("takeover checks that the run belongs to the authorized organization and repository", async () => {
    signedIn = true;
    const response = await call(takeover, "POST", routePath("takeover"), {
      orgId: otherOrgId,
      repoId: otherRepoId,
      runId,
    });
    expect(response.status).toBe(404);
    expect(signal).not.toHaveBeenCalled();
  });

  test("takeover checks the repository even within the same organization", async () => {
    signedIn = true;
    membership = { orgId, role: "maintainer" };
    const response = await call(takeover, "POST", routePath("takeover"), {
      orgId,
      repoId: otherRepoId,
      runId,
    });
    expect(response.status).toBe(404);
    expect(signal).not.toHaveBeenCalled();
  });

  test("takeover rejects a malformed explicit organization without resolving the run", async () => {
    signedIn = true;
    membership = { orgId, role: "maintainer" };
    const response = await call(takeover, "POST", routePath("takeover"), {
      orgId: "invalid",
      repoId,
      runId,
    });
    expect(response.status).toBe(403);
    expect(db.select).not.toHaveBeenCalled();
    expect(signal).not.toHaveBeenCalled();
  });

  test("standalone takeover conceals runs from non-members of the owning organization", async () => {
    signedIn = true;
    const missingRunId = issueId;
    const [inaccessible, missing] = await Promise.all([
      call(standaloneTakeover, "POST", `runs/${runId}/takeover`, { runId }),
      call(standaloneTakeover, "POST", `runs/${missingRunId}/takeover`, { runId: missingRunId }),
    ]);
    expect(inaccessible.status).toBe(404);
    expect(missing.status).toBe(404);
    expect(await inaccessible.json()).toEqual(await missing.json());
    expect(signal).not.toHaveBeenCalled();
  });

  test.each(["viewer", "contributor"] as const)("retry-tests rejects a %s", async (role) => {
    signedIn = true;
    membership = { orgId, role };
    status = "test_failed";
    expect((await call(retry, "POST", routePath("retry-tests"))).status).toBe(403);
    expect(signal).not.toHaveBeenCalled();
  });

  test.each(["maintainer", "owner"] as const)("retry-tests allows the %s role", async (role) => {
    signedIn = true;
    membership = { orgId, role };
    status = "test_failed";
    expect((await call(retry, "POST", routePath("retry-tests"))).status).toBe(200);
    expect(signal).toHaveBeenCalledWith(runId, "retry_tests", userId);
  });

  test("resuming a run with a budget cap change requires an owner", async () => {
    signedIn = true;
    membership = { orgId, role: "maintainer" };
    const response = await call(resumeBudget, "POST", routePath("resume-budget"), undefined, {
      newCapAmount: 200,
    });
    expect(response.status).toBe(403);
    expect(db.update).not.toHaveBeenCalled();
    expect(signal).not.toHaveBeenCalled();
  });

  test("a maintainer may resume a run without modifying its budget cap", async () => {
    signedIn = true;
    membership = { orgId, role: "maintainer" };
    expect((await call(resumeBudget, "POST", routePath("resume-budget"))).status).toBe(200);
    expect(signal).toHaveBeenCalledWith(runId, "resume_budget", userId);
  });

  test("an owner may change the repository cap while resuming a run", async () => {
    signedIn = true;
    membership = { orgId, role: "owner" };
    const response = await call(resumeBudget, "POST", routePath("resume-budget"), undefined, {
      newCapAmount: 200,
    });
    expect(response.status).toBe(200);
    expect(signal).toHaveBeenCalledWith(runId, "resume_budget", userId);
  });

  test("rerun refuses a stored issue association outside the repository", async () => {
    signedIn = true;
    membership = { orgId, role: "maintainer" };
    issueRepoId = otherRepoId;
    const response = await call(rerun, "POST", routePath("rerun"));
    expect(response.status).toBe(409);
    expect(start).not.toHaveBeenCalled();
  });

  test("rerun still starts from an issue in the repository", async () => {
    signedIn = true;
    membership = { orgId, role: "maintainer" };
    expect((await call(rerun, "POST", routePath("rerun"))).status).toBe(201);
  });
});

describe("Tracking and run review authorization", () => {
  for (const [suffix, method, handler, body] of runRoutes) {
    test(`a requester outside the owning organization cannot access ${suffix || "run detail"}`, async () => {
      signedIn = true;
      const response = await call(handler, method, routePath(suffix), undefined, body);
      expect(response.status).toBe(403);
      const payload = await response.json();
      expect(payload).not.toHaveProperty("events");
      expect(payload).not.toHaveProperty("token");
      expect(db.select).toHaveBeenCalledTimes(1);
      expect(signal).not.toHaveBeenCalled();
    });

    test(`${suffix || "run detail"} binds the run to the authorized org and repo`, async () => {
      signedIn = true;
      membership = { orgId: otherOrgId, role: "maintainer" };
      expect(
        (await call(handler, method, routePath(suffix), { orgId: otherOrgId, repoId, runId }, body))
          .status
      ).toBe(404);
      membership = { orgId, role: "maintainer" };
      expect(
        (
          await call(
            handler,
            method,
            routePath(suffix),
            { orgId, repoId: otherRepoId, runId },
            body
          )
        ).status
      ).toBe(404);
      expect(signal).not.toHaveBeenCalled();
    });
  }

  test.each([
    ["viewer", "plan/edit", edit, { instruction: "Update the plan" }],
    ["viewer", "plan/regenerate", regenerate, {}],
    ["contributor", "approve", approve, { approved: true, userId }],
    ["contributor", "reject", reject, {}],
  ] as const)("%s cannot call %s", async (role, suffix, handler, body) => {
    signedIn = true;
    membership = { orgId, role };
    status = "awaiting_approval";
    expect((await call(handler, "POST", routePath(suffix), undefined, body)).status).toBe(403);
    expect(signal).not.toHaveBeenCalled();
  });

  test("viewer backfill returns only events scoped to the owned run, organization, and repository", async () => {
    signedIn = true;
    membership = { orgId, role: "viewer" };
    const response = await call(events, "GET", routePath("events"));
    expect(response.status).toBe(200);
    expect((await response.json()).events.map((row: { id: string }) => row.id)).toEqual([
      "correct scope",
    ]);
  });

  test("viewer can mint an HS256 token scoped to the owned run and organization for five minutes", async () => {
    signedIn = true;
    membership = { orgId, role: "viewer" };
    const secret = "unit-test-signing-key";
    const previous = process.env.SSE_TOKEN_SECRET;
    process.env.SSE_TOKEN_SECRET = secret;
    try {
      const response = await call(token, "POST", routePath("events/token"));
      expect(response.status).toBe(200);
      const { payload } = await jwtVerify(
        (await response.json()).token,
        new TextEncoder().encode(secret),
        {
          algorithms: ["HS256"],
        }
      );
      expect(payload).toMatchObject({ runId, orgId });
      expect(Number(payload.exp) - Number(payload.iat)).toBe(300);
    } finally {
      if (previous === undefined) delete process.env.SSE_TOKEN_SECRET;
      else process.env.SSE_TOKEN_SECRET = previous;
    }
  });
});
