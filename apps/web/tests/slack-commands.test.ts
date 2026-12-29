import { describe, expect, it, beforeEach, afterEach, spyOn } from "bun:test";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { POST as commandsPost } from "../src/app/api/slack/commands/route";
import { verifySlackRequest } from "../src/lib/slack/verify";
import { RUN_NOT_FOUND_TEXT } from "../src/lib/slack/command-handlers";
import * as temporalModule from "../src/lib/temporal";
import * as userMapping from "../src/lib/slack/user-mapping";
import { db } from "../src/db";

const TEST_SECRET = "test_slack_signing_secret_0123456789abcdef";
const TEAM_ID_1 = "T01WORKSPACEA";
const ORG_ID_1 = "b2222222-2222-2222-2222-222222222222";
const RUN_ID_ORG1 = "d4444444-4444-4444-4444-444444444444";
const RUN_ID_ORG2 = "e5555555-5555-5555-5555-555555555555";
const RESPONSE_URL = "https://hooks.slack.com/workspaces/T01WORKSPACEA/x";

let memberSpy: ReturnType<typeof spyOn<typeof userMapping, "resolveSlackUserToMember">>;
let originalSigningSecret: string | undefined;

beforeEach(() => {
  memberSpy = spyOn(userMapping, "resolveSlackUserToMember").mockResolvedValue({
    userId: "linked-user",
    role: "maintainer",
  });
  originalSigningSecret = process.env.SLACK_SIGNING_SECRET;
  process.env.SLACK_SIGNING_SECRET = TEST_SECRET;
});

afterEach(() => {
  memberSpy.mockRestore();
  if (originalSigningSecret === undefined) delete process.env.SLACK_SIGNING_SECRET;
  else process.env.SLACK_SIGNING_SECRET = originalSigningSecret;
});

/** Slack's signing scheme: `v0=<hmac-sha256(v0:<ts>:<body>)>`. */
function signSlackRequest(
  body: string,
  secret: string,
  timestamp: number = Math.floor(Date.now() / 1000)
): { signature: string; timestamp: string } {
  const base = `v0:${timestamp}:${body}`;
  const hex = crypto.createHmac("sha256", secret).update(base).digest("hex");
  return { signature: `v0=${hex}`, timestamp: String(timestamp) };
}

/** Encode a slash-command payload exactly the way Slack posts it (urlencoded). */
function encodeCommandBody(opts: {
  teamId: string;
  command: string;
  text: string;
  responseUrl: string;
}): string {
  return new URLSearchParams({
    team_id: opts.teamId,
    command: opts.command,
    text: opts.text,
    response_url: opts.responseUrl,
    user_id: "U0123456789",
  }).toString();
}

function buildCommandRequest(
  body: string,
  opts: { signature?: string; timestamp?: string } = {}
): NextRequest {
  const ts = opts.timestamp ?? String(Math.floor(Date.now() / 1000));
  const sig = opts.signature ?? signSlackRequest(body, TEST_SECRET, Number(ts)).signature;
  return new NextRequest("http://localhost:3000/api/slack/commands", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-slack-signature": sig,
      "x-slack-request-timestamp": ts,
    },
    body,
  });
}

/**
 * Fluent Drizzle-chain mock: each `db.select()` call pops the next result set.
 * Order of calls is deterministic within a handler (installation → run → events).
 */
function mockSelectQueue(...resultSets: unknown[][]) {
  let i = 0;
  return spyOn(db as unknown as { select: () => unknown }, "select").mockImplementation(() => {
    const rows = resultSets[Math.min(i, resultSets.length - 1)] ?? [];
    i += 1;
    const q: Record<string, unknown> = {
      from: () => q,
      innerJoin: () => q,
      leftJoin: () => q,
      where: () => q,
      orderBy: () => q,
      limit: () => rows,
    };
    return q;
  });
}

function flattenBlocks(data: { blocks?: Array<Record<string, unknown>> }): string {
  const blocks = data.blocks ?? [];
  return blocks
    .map((b) => {
      const block = b as {
        type?: string;
        text?: { text?: unknown };
        elements?: Array<{ text?: unknown }>;
      };
      if (block.type === "section" || block.type === "header")
        return String(block.text?.text ?? "");
      if (block.type === "context") {
        return (block.elements ?? []).map((e) => String(e.text ?? "")).join(" ");
      }
      return "";
    })
    .join("\n");
}

describe("Task 166: Slack request signature verification (shared util, exercised here)", () => {
  const rawBody = encodeCommandBody({
    teamId: TEAM_ID_1,
    command: "/devorbit",
    text: "status",
    responseUrl: RESPONSE_URL,
  });

  it("accepts a mathematically valid signature", () => {
    const { signature, timestamp } = signSlackRequest(rawBody, TEST_SECRET);
    expect(verifySlackRequest(rawBody, timestamp, signature, TEST_SECRET)).toBe(true);
  });

  it("rejects a signature produced with a different secret", () => {
    const { signature, timestamp } = signSlackRequest(rawBody, "wrong_secret_1234567890abcdef");
    expect(verifySlackRequest(rawBody, timestamp, signature, TEST_SECRET)).toBe(false);
  });

  it("rejects a mutated body (1-character tamper)", () => {
    const { signature, timestamp } = signSlackRequest(rawBody, TEST_SECRET);
    const tampered = rawBody.replace("status", "staus");
    expect(verifySlackRequest(tampered, timestamp, signature, TEST_SECRET)).toBe(false);
  });

  it("rejects missing signature or timestamp headers", () => {
    expect(verifySlackRequest(rawBody, null, "v0=abc", TEST_SECRET)).toBe(false);
    expect(verifySlackRequest(rawBody, "1", null, TEST_SECRET)).toBe(false);
  });

  it("rejects a timestamp older than the 5-minute replay window", () => {
    const old = Math.floor(Date.now() / 1000) - 301;
    const { signature } = signSlackRequest(rawBody, TEST_SECRET, old);
    expect(verifySlackRequest(rawBody, String(old), signature, TEST_SECRET)).toBe(false);
  });

  it("rejects a timestamp too far in the future", () => {
    const future = Math.floor(Date.now() / 1000) + 301;
    const { signature } = signSlackRequest(rawBody, TEST_SECRET, future);
    expect(verifySlackRequest(rawBody, String(future), signature, TEST_SECRET)).toBe(false);
  });

  it("rejects malformed signature headers missing the v0= prefix", () => {
    const { timestamp } = signSlackRequest(rawBody, TEST_SECRET);
    const bareHex = crypto
      .createHmac("sha256", TEST_SECRET)
      .update(`v0:${timestamp}:${rawBody}`)
      .digest("hex");
    expect(verifySlackRequest(rawBody, timestamp, bareHex, TEST_SECRET)).toBe(false);
    expect(verifySlackRequest(rawBody, timestamp, `v1=${bareHex}`, TEST_SECRET)).toBe(false);
  });

  it("fails closed on an empty secret", () => {
    const { signature, timestamp } = signSlackRequest(rawBody, TEST_SECRET);
    expect(verifySlackRequest(rawBody, timestamp, signature, "")).toBe(false);
  });
});

describe("Task 167: POST /api/slack/commands", () => {
  const helpBody = encodeCommandBody({
    teamId: TEAM_ID_1,
    command: "/devorbit",
    text: "help",
    responseUrl: RESPONSE_URL,
  });

  it("returns 401 for an invalid signature and never touches the DB", async () => {
    const selectSpy = mockSelectQueue();
    const body = encodeCommandBody({
      teamId: TEAM_ID_1,
      command: "/devorbit",
      text: "status " + RUN_ID_ORG1,
      responseUrl: RESPONSE_URL,
    });
    const validSig = signSlackRequest(body, TEST_SECRET).signature;
    const tampered = body.replace(`status+${RUN_ID_ORG1}`, "staus+" + RUN_ID_ORG1 + "x");
    const req = buildCommandRequest(tampered, { signature: validSig });
    try {
      const res = await commandsPost(req);
      expect(res.status).toBe(401);
      expect(selectSpy).not.toHaveBeenCalled();
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("returns 401 when the signature header is missing", async () => {
    const req = new NextRequest("http://localhost:3000/api/slack/commands", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: helpBody,
    });
    const res = await commandsPost(req);
    expect(res.status).toBe(401);
  });

  it("returns 400 when required payload fields are missing", async () => {
    const req = buildCommandRequest("command=%2Fdevorbit&text=help");
    const res = await commandsPost(req);
    expect(res.status).toBe(400);
  });

  it("shows an ephemeral error for an unconnected workspace", async () => {
    const selectSpy = mockSelectQueue([]);
    const req = buildCommandRequest(helpBody);
    try {
      const res = await commandsPost(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.response_type).toBe("ephemeral");
      expect(flattenBlocks(data)).toContain("not connected to DevOrbit");
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("help (empty text) returns an ephemeral command list", async () => {
    const selectSpy = mockSelectQueue([{ orgId: ORG_ID_1 }]);
    const req = buildCommandRequest(helpBody);
    try {
      const res = await commandsPost(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      const flat = flattenBlocks(data);
      expect(flat).toContain("DevOrbit slash commands");
      expect(flat).toContain("/devorbit status <run_id>");
      expect(flat).toContain("/devorbit cancel <run_id>");
    } finally {
      selectSpy.mockRestore();
    }
  });

  it.each(["status", "cancel"])(
    "denies %s to a workspace user without org membership",
    async (subcommand) => {
      memberSpy.mockResolvedValue(null);
      const selectSpy = mockSelectQueue([{ orgId: ORG_ID_1 }], [{ id: RUN_ID_ORG1 }]);
      const cancelSpy = spyOn(temporalModule, "cancelRunWorkflow").mockResolvedValue(undefined);
      try {
        const body = encodeCommandBody({
          teamId: TEAM_ID_1,
          command: "/devorbit",
          text: `${subcommand} ${RUN_ID_ORG1}`,
          responseUrl: RESPONSE_URL,
        });
        const response = await commandsPost(buildCommandRequest(body));
        expect(flattenBlocks(await response.json())).toBe(RUN_NOT_FOUND_TEXT);
        expect(selectSpy).toHaveBeenCalledTimes(1);
        expect(cancelSpy).not.toHaveBeenCalled();
      } finally {
        selectSpy.mockRestore();
        cancelSpy.mockRestore();
      }
    }
  );

  it("status <run_id> returns an ephemeral message with run state, issue, and events", async () => {
    const selectSpy = mockSelectQueue(
      [{ orgId: ORG_ID_1 }],
      [
        {
          id: RUN_ID_ORG1,
          status: "executing",
          repoFullName: "acme/web",
          issueNumber: 42,
          issueTitle: "Fix auth",
          modelName: "claude-sonnet-5",
          totalCost: "1.234500",
          prUrl: null,
          updatedAt: new Date("2026-09-06T00:00:00Z"),
        },
      ],
      [
        { eventType: "llm.call", summaryText: "Called the model", timestamp: new Date() },
        { eventType: "sandbox.started", summaryText: "Provisioned sandbox", timestamp: new Date() },
      ]
    );
    const body = encodeCommandBody({
      teamId: TEAM_ID_1,
      command: "/devorbit",
      text: "status " + RUN_ID_ORG1,
      responseUrl: RESPONSE_URL,
    });
    const req = buildCommandRequest(body);
    try {
      const res = await commandsPost(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.response_type).toBe("ephemeral");
      const flat = flattenBlocks(data);
      expect(flat).toContain("executing");
      expect(flat).toContain("#42 Fix auth");
      expect(flat).toContain("acme/web");
      expect(flat).toContain("llm.call");
    } finally {
      selectSpy.mockRestore();
    }
  });

  it("cancel <run_id> dispatches the Temporal cancellation signal and confirms", async () => {
    const cancelSpy = spyOn(temporalModule, "cancelRunWorkflow").mockResolvedValue(undefined);
    const selectSpy = mockSelectQueue([{ orgId: ORG_ID_1 }], [{ id: RUN_ID_ORG1 }]);
    const body = encodeCommandBody({
      teamId: TEAM_ID_1,
      command: "/devorbit",
      text: "cancel " + RUN_ID_ORG1,
      responseUrl: RESPONSE_URL,
    });
    const req = buildCommandRequest(body);
    try {
      const res = await commandsPost(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      const flat = flattenBlocks(data);
      expect(flat).toContain(`Run ${RUN_ID_ORG1} cancellation initiated.`);
      expect(cancelSpy).toHaveBeenCalledWith(RUN_ID_ORG1);
    } finally {
      cancelSpy.mockRestore();
      selectSpy.mockRestore();
    }
  });

  it("The Tenant Isolation Test: cancel for another org's run returns Not Found and NEVER dispatches the signal", async () => {
    const cancelSpy = spyOn(temporalModule, "cancelRunWorkflow").mockResolvedValue(undefined);
    // team_id_1 maps to org_id_1; the run row lookup for org_id_1 is empty for this run_id.
    const selectSpy = mockSelectQueue([{ orgId: ORG_ID_1 }], []);
    const body = encodeCommandBody({
      teamId: TEAM_ID_1,
      command: "/devorbit",
      text: "cancel " + RUN_ID_ORG2,
      responseUrl: RESPONSE_URL,
    });
    const req = buildCommandRequest(body);
    try {
      const res = await commandsPost(req);
      expect(res.status).toBe(200);
      const data = await res.json();
      const flat = flattenBlocks(data);
      expect(flat).toContain(RUN_NOT_FOUND_TEXT);
      expect(cancelSpy).not.toHaveBeenCalled();
    } finally {
      cancelSpy.mockRestore();
      selectSpy.mockRestore();
    }
  });

  it("a non-UUID run id fails the ownership gate without any DB run lookup or Temporal dispatch", async () => {
    const cancelSpy = spyOn(temporalModule, "cancelRunWorkflow").mockResolvedValue(undefined);
    // Only the installation lookup happens — no run lookup for a malformed id.
    const selectSpy = mockSelectQueue([{ orgId: ORG_ID_1 }]);
    const body = encodeCommandBody({
      teamId: TEAM_ID_1,
      command: "/devorbit",
      text: "cancel definitely-not-a-uuid",
      responseUrl: RESPONSE_URL,
    });
    const req = buildCommandRequest(body);
    try {
      const res = await commandsPost(req);
      const data = await res.json();
      const flat = flattenBlocks(data);
      expect(flat).toContain(RUN_NOT_FOUND_TEXT);
      expect(cancelSpy).not.toHaveBeenCalled();
    } finally {
      cancelSpy.mockRestore();
      selectSpy.mockRestore();
    }
  });
});
