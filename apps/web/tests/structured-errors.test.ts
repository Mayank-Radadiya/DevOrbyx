import { describe, expect, it, spyOn } from "bun:test";
import { NextRequest } from "next/server";
import * as Sentry from "@sentry/nextjs";
import {
  ApiError,
  BadRequestError,
  UnauthorizedError,
  ForbiddenError,
  NotFoundError,
  ValidationError,
  RateLimitError,
  DatabaseConnectionError,
  createErrorResponse,
  toErrorResponse,
  withErrorHandler,
  getCorrelationId,
} from "../src/lib/exceptions";

describe("Next.js Structured Error Handling & Masking (Task 151)", () => {
  it("generates consistent standardized JSON error shapes", async () => {
    const res = createErrorResponse(
      400,
      "CUSTOM_BAD_REQUEST",
      "Invalid parameters provided",
      { field: "email", reason: "invalid" },
      "test-corr-id-123"
    );

    expect(res.status).toBe(400);
    expect(res.headers.get("x-correlation-id")).toBe("test-corr-id-123");
    expect(res.headers.get("x-request-id")).toBe("test-corr-id-123");

    const json = await res.json();
    expect(json).toEqual({
      error: {
        code: "CUSTOM_BAD_REQUEST",
        message: "Invalid parameters provided",
        details: { field: "email", reason: "invalid" },
        requestId: "test-corr-id-123",
        correlation_id: "test-corr-id-123",
      },
    });
  });

  it("handles operational errors with proper status codes and details", async () => {
    const badReq = new BadRequestError("Invalid payload", { issueId: "missing" });
    const req = new NextRequest("http://localhost:3000/api/test", {
      headers: { "x-request-id": "req-xyz-456" },
    });

    const res = toErrorResponse(badReq, req);
    expect(res.status).toBe(400);
    const json = await res.json();
    expect(json.error.code).toBe("BAD_REQUEST");
    expect(json.error.message).toBe("Invalid payload");
    expect(json.error.details).toEqual({ issueId: "missing" });
    expect(json.error.requestId).toBe("req-xyz-456");
  });

  it("creates operational error instances and correlation IDs correctly", () => {
    const unauth = new UnauthorizedError();
    expect(unauth.statusCode).toBe(401);
    expect(unauth.code).toBe("UNAUTHORIZED");

    const forbidden = new ForbiddenError();
    expect(forbidden.statusCode).toBe(403);
    expect(forbidden.code).toBe("FORBIDDEN");

    const notFound = new NotFoundError();
    expect(notFound.statusCode).toBe(404);
    expect(notFound.code).toBe("NOT_FOUND");

    const valErr = new ValidationError("Schema failed", { path: ["body"] });
    expect(valErr.statusCode).toBe(422);
    expect(valErr.code).toBe("VALIDATION_ERROR");

    const rateLimit = new RateLimitError();
    expect(rateLimit.statusCode).toBe(429);
    expect(rateLimit.code).toBe("RATE_LIMITED");

    const baseAppErr = new ApiError(503, "SERVICE_UNAVAILABLE", "Service Down");
    expect(baseAppErr.statusCode).toBe(503);

    const generatedId = getCorrelationId();
    expect(generatedId).toBeDefined();
    expect(typeof generatedId).toBe("string");
  });

  it("The Error Masking Test: masks sensitive database connection errors and stack traces", async () => {
    const sensitiveDsn =
      "postgresql://postgres:super_secret_db_pass_999@internal-cluster.db.prod:5432/devorbyx_production";
    const sensitiveError = new DatabaseConnectionError(`Failed to connect to ${sensitiveDsn}`);

    const captureSpy = spyOn(Sentry, "captureException").mockImplementation(
      () => "sentry-event-id"
    );

    const req = new NextRequest(
      "http://localhost:3000/api/runs/12345678-1234-1234-1234-123456789abc/execute",
      {
        headers: { "x-correlation-id": "corr-uuid-789" },
      }
    );

    try {
      const res = toErrorResponse(sensitiveError, req);
      expect(res.status).toBe(500);

      const json = await res.json();
      const stringifiedBody = JSON.stringify(json);

      // 1. Assert standardized 500 response shape
      expect(json.error.code).toBe("INTERNAL_SERVER_ERROR");
      expect(json.error.message).toBe("Internal Server Error");
      expect(json.error.details).toBeNull();
      expect(json.error.requestId).toBe("corr-uuid-789");

      // 2. Assert sensitive connection string and credentials NEVER leak to the HTTP response
      expect(stringifiedBody).not.toContain(sensitiveDsn);
      expect(stringifiedBody).not.toContain("super_secret_db_pass_999");
      expect(stringifiedBody).not.toContain("internal-cluster.db.prod");
      expect(stringifiedBody).not.toContain("DatabaseConnectionError");

      // 3. Assert error was captured by Sentry
      expect(captureSpy).toHaveBeenCalled();
    } finally {
      captureSpy.mockRestore();
    }
  });

  it("withErrorHandler catches unhandled errors and maps them to standard JSON responses", async () => {
    const captureSpy = spyOn(Sentry, "captureException").mockImplementation(() => "event-1");

    const failingHandler = withErrorHandler(async () => {
      throw new Error(
        "Unexpected crash inside internal calculation with secret: sk_test_secret_abc123"
      );
    });

    const req = new NextRequest("http://localhost:3000/api/orgs/org-123", {
      headers: { "x-request-id": "req-crash-101" },
    });

    try {
      const res = await failingHandler(req);
      expect(res.status).toBe(500);

      const json = await res.json();
      expect(json.error.code).toBe("INTERNAL_SERVER_ERROR");
      expect(json.error.message).toBe("Internal Server Error");
      expect(json.error.details).toBeNull();
      expect(json.error.requestId).toBe("req-crash-101");

      const body = JSON.stringify(json);
      expect(body).not.toContain("sk_test_secret_abc123");
      expect(captureSpy).toHaveBeenCalled();
    } finally {
      captureSpy.mockRestore();
    }
  });

  it("handles duck-typed 4xx errors properly", async () => {
    const customAuthError = Object.assign(new Error("Session has expired"), { status: 401 });

    const res = toErrorResponse(customAuthError);
    expect(res.status).toBe(401);
    const json = await res.json();
    expect(json.error.code).toBe("UNAUTHORIZED");
    expect(json.error.message).toBe("Session has expired");
  });

  it("uses string fallbacks for malformed duck-typed 4xx error fields", async () => {
    const response = toErrorResponse({
      status: 400,
      code: { unexpected: true },
      message: 17,
      details: { field: "email" },
    });

    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatchObject({
      code: "BAD_REQUEST",
      message: "Client error",
      details: { field: "email" },
    });
  });
});
