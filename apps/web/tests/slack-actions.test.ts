import { describe, expect, it, spyOn, beforeEach, afterEach, mock } from "bun:test";
import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { db } from "@/db";

const SECRET = "test_slack_signing_secret_32chars!!";
const ORG_ID = "b2222222-2222-2222-2222-222222222222";
const RUN_ID = "c3333333-3333-3333-3333-333333333333";
const TEAM_ID = "T12345678";
const RESPONSE_URL = "https://hooks.slack.com/actions/T/B/XXXX";

const signalState = {
  calls: [] as { workflowId: string; signal: string; args: unknown[] }[],
  error: null as Error | null,
};

// Mock temporal BEFORE importing the route module
mock.module("@/lib/temporal", () => ({
  signalRunWorkflow: async (workflowId: string, signal: string, ...args: unknown[]) => {
    if (signalState.error) throw signalState.error;
    signalState.calls.push({ workflowId, signal, args });
  },
}));

mock.module("@/lib/audit-logger", () => ({
  logAuditAction: async () => ({ id: "mock_audit_id" }),
}));

// Task 176: Slack clicker identity. Tests override per-case via memberState.
export const memberState: { member: { userId: string; role: string } | null } = {
  member: { userId: "u-maintainer-1", role: "maintainer" },
};
mock.module("@/lib/slack/user-mapping", () => ({
  resolveSlackUserToMember: async () => memberState.member,
  fetchSlackUserEmail: async () => "alice@example.com",
}));

const { POST } = await import("../src/app/api/slack/actions/route");

const dbMock = db as unknown as {
  select: (...args: unknown[]) => unknown;
  update: (...args: unknown[]) => unknown;
};

interface DbState {
  installation: Record<string, unknown> | null;
  run: Record<string, unknown> | null;
}
const state: DbState = { installation: null, run: null };
let selectCalls = 0;

function sign(ts: string, body: string): string {
  return `v0=${createHmac("sha256", SECRET).update(`v0:${ts}:${body}`, "utf8").digest("hex")}`;
}

function buildPayload(actionId: string, overrides: Record<string, unknown> = {}) {
  return {
    type: "block_actions",
    team: { id: TEAM_ID },
    user: { id: "U999", username: "alice" },
    actions: [{ action_id: actionId, value: JSON.stringify({ runId: RUN_ID, orgId: ORG_ID }) }],
    response_url: RESPONSE_URL,
    channel: { id: "C123" },
    message: {
      ts: "1700000000.0001",
      blocks: [
        { type: "header", text: { type: "plain_text", text: "Gate A" } },
        { type: "actions", block_id: "gate_actions_x", elements: [] },
      ],
    },
    ...overrides,
  };
}

function signedRequest(payload: Record<string, unknown>): NextRequest {
  const rawBody = `payload=${encodeURIComponent(JSON.stringify(payload))}`;
  const ts = String(Math.floor(Date.now() / 1000));
  return new NextRequest("http://localhost:3000/api/slack/actions", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-slack-signature": sign(ts, rawBody),
      "x-slack-request-timestamp": ts,
    },
    body: rawBody,
  });
}

describe("Task 166: POST /api/slack/actions", () => {
  let fetchSpy: ReturnType<typeof spyOn>;
  let fetchCalls: { url: unknown; body: Record<string, unknown> }[];
  let updateSpy: ReturnType<typeof spyOn>;
  let selectSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    process.env.SLACK_SIGNING_SECRET = SECRET;
    memberState.member = { userId: "u-maintainer-1", role: "maintainer" };
    signalState.calls = [];
    signalState.error = null;
    fetchCalls = [];
    state.installation = {
      orgId: ORG_ID,
      teamId: TEAM_ID,
      botTokenEncrypted: "enc",
    };
    state.run = {
      id: RUN_ID,
      status: "awaiting_approval",
      temporalWorkflowId: null,
      branchName: "devorbyx/fix-x",
      orgId: ORG_ID,
    };
    selectCalls = 0;
    fetchSpy = spyOn(globalThis, "fetch").mockImplementation((async (
      url: unknown,
      init: unknown
    ) => {
      fetchCalls.push({
        url,
        body: JSON.parse((init as { body: string }).body as string),
      });
      return new Response("ok", { status: 200 });
    }) as typeof fetch);
    selectSpy = spyOn(dbMock, "select").mockImplementation((() => {
      selectCalls += 1;
      const row = selectCalls % 2 === 1 ? state.installation : state.run;
      const terminal = { where: () => ({ limit: async () => (row ? [row] : []) }) };
      return {
        from: () => ({
          where: () => ({ limit: async () => (row ? [row] : []) }),
          innerJoin: () => terminal,
        }),
      };
    }) as never);
    updateSpy = spyOn(dbMock, "update").mockImplementation((() => ({
      set: () => ({
        where: async () => [],
      }),
    })) as never);
  });

  afterEach(() => {
    fetchSpy.mockRestore();
    selectSpy.mockRestore();
    updateSpy.mockRestore();
    delete process.env.SLACK_SIGNING_SECRET;
  });

  it("approve click signals Temporal and rewrites the message without buttons", async () => {
    const res = await POST(signedRequest(buildPayload("approve_gate_a")));
    expect(res.status).toBe(200);
    expect(signalState.calls).toHaveLength(1);
    expect(signalState.calls[0]).toMatchObject({ signal: "approve" });
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchCalls[0]!.url).toBe(RESPONSE_URL);
    const blocks = (fetchCalls[0]!.body as { blocks: { type: string }[] }).blocks;
    expect(blocks.some((b) => b.type === "actions")).toBe(false);
    expect(JSON.stringify(blocks)).toContain("Action 'approve' taken by @alice");
  });

  it("takeover click signals human_takeover", async () => {
    const res = await POST(signedRequest(buildPayload("takeover_run")));
    expect(res.status).toBe(200);
    expect(signalState.calls[0]).toMatchObject({ signal: "human_takeover" });
    const data = await res.json();
    expect(data).toMatchObject({ ok: true, status: "human_takeover" });
  });

  it("rejects invalid signatures with 401 without touching Temporal", async () => {
    const payload = buildPayload("approve_gate_a");
    const rawBody = `payload=${encodeURIComponent(JSON.stringify(payload))}`;
    const ts = String(Math.floor(Date.now() / 1000));
    const req = new NextRequest("http://localhost:3000/api/slack/actions", {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        "x-slack-signature": `${sign(ts, rawBody)}tampered`,
        "x-slack-request-timestamp": ts,
      },
      body: rawBody,
    });
    const res = await POST(req);
    expect(res.status).toBe(401);
    expect(signalState.calls).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("rejects cross-tenant team mismatch with 403", async () => {
    state.installation = { orgId: ORG_ID, teamId: "T_OTHER", botTokenEncrypted: "enc" };
    const res = await POST(signedRequest(buildPayload("approve_gate_a")));
    expect(res.status).toBe(403);
    expect(signalState.calls).toHaveLength(0);
  });

  it("stale click on a cancelled run updates the message, no signal", async () => {
    state.run = {
      id: RUN_ID,
      status: "cancelled",
      temporalWorkflowId: null,
      branchName: "devorbyx/fix-x",
      orgId: ORG_ID,
    };
    const res = await POST(signedRequest(buildPayload("approve_gate_a")));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true, stale: true, status: "cancelled" });
    expect(signalState.calls).toHaveLength(0);
    expect(JSON.stringify(fetchCalls[0])).toContain(
      "Run is no longer awaiting approval (Current status: cancelled)."
    );
  });

  it("unmapped clicker gets 403 with buttons stripped, no signal (Task 176)", async () => {
    memberState.member = null;
    const res = await POST(signedRequest(buildPayload("approve_gate_a")));
    expect(res.status).toBe(403);
    expect(signalState.calls).toHaveLength(0);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(fetchCalls[0])).toContain("Not authorized");
  });

  it("contributor clicker gets 403, no signal (Task 176)", async () => {
    memberState.member = { userId: "u-contrib-1", role: "contributor" };
    const res = await POST(signedRequest(buildPayload("approve_gate_a")));
    expect(res.status).toBe(403);
    expect(signalState.calls).toHaveLength(0);
  });
});
