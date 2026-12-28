import { beforeEach, expect, it, mock } from "bun:test";
import { NextRequest } from "next/server";
import { resetRateLimitStore } from "@/lib/rate-limit";

const id = "f1111111-1111-4111-8111-111111111111";
let userId = "alice";
let orgId = "acme";
let dispatches = 0;

mock.module("@/lib/auth-utils", () => ({
  requireUser: async () => ({ user: { id: userId }, session: {} }),
  UnauthorizedError: class extends Error {},
  createUnauthorizedResponse: () => new Response(null, { status: 401 }),
}));
mock.module("@/lib/audit-logger", () => ({ logAuditAction: async () => {} }));
mock.module("@/lib/temporal", () => ({
  startRunWorkflow: async () => {
    throw new Error("Unexpected dispatch");
  },
  TERMINAL_RUN_STATUS_LIST: [],
  WorkflowIdReusePolicy: {},
}));
mock.module("@/lib/ip-allowlist", () => ({ enforceOrgIpAllowlist: async () => null }));
mock.module("@/lib/rbac", () => ({
  isValidUuid: () => true,
  getUserOrgRole: async () => "contributor",
  hasRequiredRole: () => true,
}));
mock.module("@/db", () => ({
  ciFailures: {},
  issues: {},
  runs: {},
  repos: {},
  db: {
    select: () => ({
      from: () => ({
        innerJoin: () => ({
          where: () => ({ limit: async () => [{ id, orgId, repoActive: true }] }),
        }),
      }),
    }),
  },
}));
mock.module("@/lib/ci/ci-fix-service", () => ({
  dispatchCiFix: async () => {
    dispatches++;
    return { success: true, runId: id, issueId: id };
  },
}));

const { POST } = await import("@/app/api/ci-failures/[id]/fix/route");

beforeEach(() => {
  resetRateLimitStore();
  dispatches = 0;
  userId = "alice";
  orgId = "acme";
});

function fix() {
  return POST(
    new NextRequest("https://example.test/api/ci-failures/" + id + "/fix", {
      method: "POST",
      headers: { "x-ratelimit-checked": "true" },
    }),
    { params: Promise.resolve({ id }) }
  );
}

it.each(["user", "organization"])(
  "enforces the resolved CI fix %s limit after proxy checks",
  async (actor) => {
    for (let i = 0; i < 10; i++) {
      expect((await fix()).status).toBe(201);
    }
    if (actor === "user") orgId = "other";
    else userId = "bob";
    const blocked = await fix();
    expect(blocked.status).toBe(429);
    expect(blocked.headers.get("Retry-After")).toBeTruthy();
    expect(dispatches).toBe(10);
  }
);

const { POST: plan } =
  await import("@/app/api/orgs/[orgId]/repos/[repoId]/issues/[issueId]/plan/route");
const { POST: run } = await import("@/app/api/orgs/[orgId]/repos/[repoId]/runs/route");
const { POST: rerun } =
  await import("@/app/api/orgs/[orgId]/repos/[repoId]/runs/[runId]/rerun/route");

it.each([
  ["issues/id/plan", plan],
  ["runs", run],
  ["runs/id/rerun", rerun],
] as const)(
  "checks the verified dispatch budget for %s even after proxy checks",
  async (path, handler) => {
    const send = () =>
      handler(
        new NextRequest("https://example.test/api/orgs/acme/repos/repo/" + path, {
          method: "POST",
          headers: { "x-ratelimit-checked": "true" },
        }),
        { params: Promise.resolve({ orgId }) }
      );
    // Missing resource parameters stop the request at validation, before any workflow can run.
    for (let i = 0; i < 10; i++) expect((await send()).status).toBe(400);
    expect((await send()).status).toBe(429);
  }
);
