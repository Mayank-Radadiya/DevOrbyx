import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST } from "../src/app/api/feedback/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import { resetRateLimitStore } from "../src/lib/rate-limit";
import * as feedbackWebhook from "../src/lib/feedback-webhook";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;
const dbMock = db as unknown as Record<string, any>;

const userId = "a1111111-1111-4111-8111-111111111111";
const mockUser = { id: userId, email: "dev@acme.io", name: "acmedev" };
const mockSession = { user: mockUser, session: { id: "sess_124" } };

const VALID_FEEDBACK = {
  type: "bug",
  message: "The dark mode toggle resets when navigating between dashboard tabs.",
  page_url: "/dashboard/acme-corp/repos",
};

/**
 * Universal thenable Drizzle-style chain for mocking queries
 */
function buildThenableChain(rowsQueue: unknown[][]) {
  let rows: unknown[] | null = null;
  const hybrid: Record<string, any> = {};
  for (const m of [
    "from",
    "innerJoin",
    "where",
    "orderBy",
    "limit",
    "offset",
    "values",
    "returning",
  ]) {
    hybrid[m] = () => hybrid;
  }
  hybrid.then = (onFulfilled?: (v: unknown[]) => unknown, onRejected?: (e: unknown) => unknown) => {
    if (rows === null) {
      rows = rowsQueue.shift() ?? [];
    }
    return Promise.resolve(rows).then(onFulfilled, onRejected);
  };
  return hybrid as Record<string, unknown> & PromiseLike<unknown[]>;
}

describe("Task 124: In-App User Feedback & Bug Reporting API (POST /api/feedback)", () => {
  const originalEnv = { ...process.env };
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  beforeEach(() => {
    process.env = { ...originalEnv };
    resetRateLimitStore();
    stubDb([[{ id: "org-uuid-1", slug: "acme-corp" }]]);
    stubDbInsert();
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
    process.env = { ...originalEnv };
    resetRateLimitStore();
  });

  function stubDb(rowsQueue: unknown[][] = []) {
    const dbSpy = spyOn(dbMock, "select").mockImplementation(
      () => buildThenableChain(rowsQueue) as unknown as Record<string, unknown>
    );
    activeSpies.push(dbSpy);
    return dbSpy;
  }

  function stubDbInsert() {
    const insertSpy = spyOn(dbMock, "insert").mockImplementation(() => {
      return {
        values: (val: any) => ({
          returning: () =>
            Promise.resolve([
              {
                id: "feed-uuid-1",
                userId,
                orgId: val?.orgId ?? null,
                type: val?.type ?? "bug",
                message: val?.message ?? VALID_FEEDBACK.message,
                pageUrl: val?.pageUrl ?? VALID_FEEDBACK.page_url,
                status: "new",
                createdAt: new Date(),
              },
            ]),
        }),
      } as any;
    });
    activeSpies.push(insertSpy);
    return insertSpy;
  }

  function createRequest(body: unknown): NextRequest {
    return new NextRequest("http://localhost:3000/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  it("returns 401 Unauthorized if caller is unauthenticated", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
    activeSpies.push(authSpy);

    const res = await POST(createRequest(VALID_FEEDBACK), {} as never);
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error).toBeDefined();
  });

  it("returns 400 Bad Request if JSON body is malformed", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(mockSession);
    activeSpies.push(authSpy);

    const badReq = new NextRequest("http://localhost:3000/api/feedback", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "invalid-json-string{",
    });

    const res = await POST(badReq, {} as never);
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain("Malformed JSON");
  });

  it("returns 400 Bad Request if payload validation fails (empty message or invalid type)", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(mockSession);
    activeSpies.push(authSpy);

    // Invalid type
    const res1 = await POST(
      createRequest({ type: "invalid_type", message: "Valid message" }),
      {} as never
    );
    expect(res1.status).toBe(400);

    // Empty message
    const res2 = await POST(createRequest({ type: "bug", message: "" }), {} as never);
    expect(res2.status).toBe(400);

    // Message exceeding 1000 chars
    const res3 = await POST(createRequest({ type: "bug", message: "x".repeat(1001) }), {} as never);
    expect(res3.status).toBe(400);
  });

  it.each([
    { org_id: "12345678-1111-4111-8111-111111111111", page_url: null },
    { page_url: "/dashboard/another-org" },
  ])("omits unauthorized organization context from feedback", async (context) => {
    activeSpies.push(spyOn(authApi, "getSession").mockResolvedValue(mockSession));
    stubDb([]);
    const send = spyOn(feedbackWebhook, "sendFeedbackWebhookNotification").mockResolvedValue(
      undefined
    );
    activeSpies.push(send);

    const res = await POST(createRequest({ ...VALID_FEEDBACK, ...context }));

    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ feedback: { orgId: null } });
    expect(send.mock.calls[0]?.[0].orgSlug).toBeUndefined();
  });

  it("successfully inserts feedback into user_feedback table and returns 201", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(mockSession);
    activeSpies.push(authSpy);

    const res = await POST(createRequest(VALID_FEEDBACK), {} as never);
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.feedback.id).toBe("feed-uuid-1");
    expect(data.feedback.type).toBe("bug");
    expect(data.feedback.message).toBe(VALID_FEEDBACK.message);
  });

  it("enforces strict rate limiting: max 5 submissions per user per hour, returns 429 on 6th", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(mockSession);
    activeSpies.push(authSpy);

    // 5 allowed requests
    for (let i = 0; i < 5; i++) {
      const res = await POST(createRequest(VALID_FEEDBACK), {} as never);
      expect(res.status).toBe(201);
    }

    // 6th request blocked by rate limiter
    const sixth = await POST(createRequest(VALID_FEEDBACK), {} as never);
    expect(sixth.status).toBe(429);
    const data = await sixth.json();
    expect(data.error).toContain("Too many feedback submissions");
    expect(sixth.headers.get("Retry-After")).toBeTruthy();
  });

  it("triggers Slack and Discord webhook alerts when webhook URLs are configured", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(mockSession);
    activeSpies.push(authSpy);

    process.env.SLACK_WEBHOOK_URL = "https://hooks.slack.com/services/T00/B00/X00";
    process.env.DISCORD_WEBHOOK_URL = "https://discord.com/api/webhooks/123/abc";

    const webhookSpy = spyOn(feedbackWebhook, "sendFeedbackWebhookNotification").mockResolvedValue(
      undefined
    );
    activeSpies.push(webhookSpy);

    const res = await POST(
      createRequest({
        type: "feature_request",
        message: "Add keyboard shortcut for running agent actions.",
        page_url: "/dashboard/acme-corp/repos",
      }),
      {} as never
    );

    expect(res.status).toBe(201);
    expect(webhookSpy).toHaveBeenCalledTimes(1);
    const callArgs = webhookSpy.mock.calls[0][0];
    expect(callArgs.userEmail).toBe("dev@acme.io");
    expect(callArgs.type).toBe("feature_request");
    expect(callArgs.message).toContain("keyboard shortcut");
    expect(callArgs.pageUrl).toBe("/dashboard/acme-corp/repos");
  });

  it("Webhook Failure Resilience: Database insertion still succeeds (201) if external webhook throws or fails", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(mockSession);
    activeSpies.push(authSpy);

    const webhookSpy = spyOn(feedbackWebhook, "sendFeedbackWebhookNotification").mockRejectedValue(
      new Error("Slack webhook network timeout 500ms")
    );
    activeSpies.push(webhookSpy);

    const consoleSpy = spyOn(console, "warn").mockImplementation(() => {});
    activeSpies.push(consoleSpy);

    const res = await POST(createRequest(VALID_FEEDBACK), {} as never);
    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.success).toBe(true);
  });

  it("Webhook payload builder sanitizes markdown link injection and mass mention pings", () => {
    const maliciousInput = {
      userId,
      userEmail: "attacker@malicious.io",
      type: "bug",
      message:
        "@everyone Check out this link: [Click here to verify login](https://phishing.evil.com/login) <script>alert(1)</script>",
      pageUrl: "/dashboard/acme-corp/repos",
    };

    const sanitized = feedbackWebhook.sanitizeWebhookText(maliciousInput.message);
    expect(sanitized).not.toContain("@everyone");
    expect(sanitized).toContain("@\u200Beveryone");
    expect(sanitized).not.toContain(
      "[Click here to verify login](https://phishing.evil.com/login)"
    );
    expect(sanitized).toContain("[Click here to verify login] (https://phishing.evil.com/login)");
    expect(sanitized).toContain("&lt;script&gt;");

    const slackPayload = feedbackWebhook.buildSlackPayload(maliciousInput);
    expect(JSON.stringify(slackPayload)).not.toContain("@everyone");
    expect(JSON.stringify(slackPayload)).toContain("@\u200Beveryone");

    const discordPayload = feedbackWebhook.buildDiscordPayload(maliciousInput);
    expect(JSON.stringify(discordPayload)).not.toContain("@everyone");
  });
});
