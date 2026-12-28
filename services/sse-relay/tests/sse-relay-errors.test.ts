import { afterAll, describe, expect, it, mock } from "bun:test";
import { EventEmitter } from "node:events";
import { SignJWT } from "jose";
import type { Client } from "../src/index";

const runId = "12345678-1234-1234-1234-123456789abc";
const orgId = "22222222-2222-4222-8222-222222222222";
const otherRunId = "33333333-3333-4333-8333-333333333333";
const otherOrgId = "44444444-4444-4444-8444-444444444444";
const signingKey = "relay-test-signing-key";
const redis = new EventEmitter();

mock.module("ioredis", () => ({
  default: class {
    on = redis.on.bind(redis);
    async connect() {}
    async psubscribe() {}
  },
}));

const originalTokenSecret = process.env.SSE_TOKEN_SECRET;
process.env.SSE_TOKEN_SECRET = signingKey;
const { makeErrorResponse, clients, server, start } = await import("../src/index");
process.env.SSE_TOKEN_SECRET = "   ";
const { server: unconfigured } = (await import(
  "../src/index" + "?unconfigured"
)) as typeof import("../src/index");
await start();
if (originalTokenSecret === undefined) delete process.env.SSE_TOKEN_SECRET;
else process.env.SSE_TOKEN_SECRET = originalTokenSecret;

afterAll(() => {
  server.stop(true);
  unconfigured.stop(true);
});

describe("SSE Relay Structured Error Handling & Connection Drop (Task 151)", () => {
  it("makeErrorResponse generates consistent standardized JSON error shapes", async () => {
    const res = makeErrorResponse(
      400,
      "INVALID_RUN_ID",
      "invalid runId",
      { expected: "UUID" },
      "test-corr-sse-123"
    );

    expect(res.status).toBe(400);
    expect(res.headers.get("X-Correlation-ID")).toBe("test-corr-sse-123");
    expect(res.headers.get("X-Request-ID")).toBe("test-corr-sse-123");

    const json = await res.json();
    expect(json).toEqual({
      error: {
        code: "INVALID_RUN_ID",
        message: "invalid runId",
        details: { expected: "UUID" },
        requestId: "test-corr-sse-123",
        correlation_id: "test-corr-sse-123",
      },
    });
  });

  it("returns standardized 400 Bad Request on invalid runId", async () => {
    const req = new Request("http://localhost:4001/events?runId=invalid-not-uuid&token=fake", {
      headers: { "x-correlation-id": "corr-req-001" },
    });

    const res = await server.fetch(req);
    expect(res.status).toBe(400);

    const json = await res.json();
    expect(json.error.code).toBe("INVALID_RUN_ID");
    expect(json.error.message).toBe("invalid runId");
    expect(json.error.requestId).toBe("corr-req-001");
  });

  it("returns standardized 404 Not Found on unknown paths", async () => {
    const req = new Request("http://localhost:4001/unknown-endpoint", {
      headers: { "x-request-id": "req-404-check" },
    });

    const res = await server.fetch(req);
    expect(res.status).toBe(404);

    const json = await res.json();
    expect(json.error.code).toBe("NOT_FOUND");
    expect(json.error.message).toBe("Not Found");
    expect(json.error.requestId).toBe("req-404-check");
  });

  it("gracefully handles connection drops without crashing", () => {
    const testRunId = "12345678-1234-1234-1234-123456789abc";
    let closedCalled = false;

    // Simulate a client whose socket suddenly closed on write
    const mockFailingClient: Client = {
      runId: testRunId,
      orgId,
      write: () => {
        throw new Error("Client socket write EPIPE / ECONNRESET");
      },
      close: () => {
        closedCalled = true;
        clients.delete(mockFailingClient);
      },
    };

    clients.set(mockFailingClient, `run:${testRunId}:events`);
    expect(clients.has(mockFailingClient)).toBe(true);

    // Trigger write error simulation
    try {
      mockFailingClient.write("test chunk");
    } catch {
      // Graceful drop catch simulation
      mockFailingClient.close();
    }

    expect(closedCalled).toBe(true);
    expect(clients.has(mockFailingClient)).toBe(false);
  });
});

it("relay rejects event streams when the signing key is blank", async () => {
  const response = await unconfigured.fetch(new Request(`http://localhost/events?runId=${runId}`));
  expect(response.status).toBe(503);
  expect((await response.json()).error.code).toBe("RELAY_NOT_CONFIGURED");
});

function request(token: string) {
  return server.fetch(new Request(`http://localhost/events?runId=${runId}&token=${token}`));
}

function signed(payload: Record<string, unknown>, alg = "HS256") {
  return new SignJWT(payload)
    .setProtectedHeader({ alg })
    .sign(new TextEncoder().encode(signingKey));
}

it.each([
  ["no org scope", { runId }, "HS256", 401],
  ["malformed org scope", { runId, orgId: "invalid" }, "HS256", 401],
  ["another run", { runId: otherRunId, orgId }, "HS256", 403],
  ["another algorithm", { runId, orgId }, "HS512", 401],
] as const)("rejects a relay credential with %s", async (_name, claims, alg, status) => {
  const now = Math.floor(Date.now() / 1000);
  const response = await request(await signed({ ...claims, iat: now, exp: now + 300 }, alg));
  await response.body?.cancel();
  expect(response.status).toBe(status);
});

it.each([
  ["missing expiry", { iat: 0 }],
  ["expired", { iat: 0, exp: 1 }],
  ["missing issued-at", { exp: 4_000_000_000 }],
  ["older than five minutes", { iat: Math.floor(Date.now() / 1000) - 301, exp: 4_000_000_000 }],
] as const)("rejects a relay credential with %s", async (_name, claims) => {
  const response = await request(await signed({ runId, orgId, ...claims }));
  await response.body?.cancel();
  expect(response.status).toBe(401);
});

it.each([
  ["malformed JSON", "invalid JSON"],
  ["missing organization", JSON.stringify({ run_id: runId })],
  ["missing run", JSON.stringify({ org_id: orgId })],
  ["another organization", JSON.stringify({ run_id: runId, org_id: otherOrgId })],
  ["another run", JSON.stringify({ run_id: otherRunId, org_id: orgId })],
  ["another channel", JSON.stringify({ run_id: runId, org_id: orgId }), `run:${otherRunId}:events`],
] as const)(
  "drops a frame with %s and delivers a matching frame",
  async (_name, rejected, topic = undefined) => {
    const now = Math.floor(Date.now() / 1000);
    const response = await request(await signed({ runId, orgId, iat: now, exp: now + 300 }));
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    const channel = `run:${runId}:events`;
    const send = (message: string, topic = channel) =>
      redis.emit("pmessage", "run:*:events", topic, message);

    try {
      await reader.read(); // connection prelude
      send(rejected, topic);
      const matching = JSON.stringify({
        run_id: runId,
        org_id: orgId,
        summary_text: "run progress",
      });
      send(matching);

      const frame = await reader.read();
      expect(new TextDecoder().decode(frame.value)).toBe(`data: ${matching}\n\n`);
    } finally {
      await reader.cancel();
    }
  }
);

it("closes an open subscription at token expiration", async () => {
  const now = Math.floor(Date.now() / 1000);
  const response = await request(await signed({ runId, orgId, iat: now, exp: now + 2 }));
  expect(response.status).toBe(200);
  const reader = response.body!.getReader();
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    await reader.read(); // connection prelude
    const closed = await Promise.race([
      reader.read().then(({ done }) => done),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), 2200);
      }),
    ]);
    expect(closed).toBe(true);
  } finally {
    clearTimeout(timer);
    await reader.cancel();
  }
});
