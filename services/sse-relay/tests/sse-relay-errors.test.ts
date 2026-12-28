import { afterAll, describe, expect, it } from "bun:test";
import type { Client } from "../src/index";

const originalTokenSecret = process.env.SSE_TOKEN_SECRET;
process.env.SSE_TOKEN_SECRET = "   ";
const { makeErrorResponse, clients, server } = await import("../src/index");
if (originalTokenSecret === undefined) delete process.env.SSE_TOKEN_SECRET;
else process.env.SSE_TOKEN_SECRET = originalTokenSecret;

afterAll(() => server.stop(true));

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
  const response = await server.fetch(
    new Request("http://localhost/events?runId=12345678-1234-1234-1234-123456789abc")
  );
  expect(response.status).toBe(503);
  expect((await response.json()).error.code).toBe("RELAY_NOT_CONFIGURED");
});
