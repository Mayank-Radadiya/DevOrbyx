import { describe, expect, it, mock } from "bun:test";

// Stub every side-effecting import before loading the route.
mock.module("@/db", () => ({
  db: { select: mock(() => undefined as unknown) },
  issues: { id: "id" },
  repos: { id: "repo_id" },
  runs: { id: "run_id" },
  users: { id: "user_id", githubUsername: "github_username" },
}));
mock.module("@/lib/temporal", () => ({
  TERMINAL_RUN_STATUS_LIST: ["merged", "failed"],
  WorkflowIdReusePolicy: { WORKFLOW_ID_REUSE_POLICY_REJECT_DUPLICATE: 1 },
  startRunWorkflow: mock(async () => ({ workflowId: "wf" })),
}));
mock.module("@/lib/audit-logger", () => ({ logAuditAction: mock(async () => {}) }));
mock.module("@/lib/rate-limit", () => ({
  checkMultiRateLimit: mock(async () => ({ allowed: true })),
  createRateLimitResponse: mock(() => new Response("limited", { status: 429 })),
}));

const sessionMock = mock(async (_req: unknown) => null as unknown);
mock.module("@/lib/auth-utils", () => ({ getServerSession: sessionMock }));

import { POST } from "@/app/api/claim/[issueId]/route";

const fakeReq = {} as Parameters<typeof POST>[0];

describe("POST /api/claim failure cases", () => {
  it("401 when unauthenticated (before touching DB)", async () => {
    sessionMock.mockResolvedValueOnce(null);
    const res = await POST(fakeReq, { params: Promise.resolve({ issueId: "any" }) });
    expect(res.status).toBe(401);
  });

  it("400 on malformed issue id (no DB existence leak)", async () => {
    sessionMock.mockResolvedValueOnce({ user: { id: "u1" } });
    const res = await POST(fakeReq, { params: Promise.resolve({ issueId: "not-a-uuid" }) });
    expect(res.status).toBe(400);
  });
});
