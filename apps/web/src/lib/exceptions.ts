import { NextResponse, type NextRequest } from "next/server";
import * as Sentry from "@sentry/nextjs";
import type { StandardApiErrorResponse } from "@devorbyx/shared-types";

const CLIENT_ERROR_CODES: Record<number, string> = {
  400: "BAD_REQUEST",
  401: "UNAUTHORIZED",
  403: "FORBIDDEN",
  404: "NOT_FOUND",
  409: "CONFLICT",
  422: "VALIDATION_ERROR",
  429: "RATE_LIMITED",
};

function readProperty(value: unknown, key: string): unknown {
  if ((typeof value === "object" && value !== null) || typeof value === "function") {
    return Reflect.get(value, key);
  }
  return undefined;
}

/**
 * Base operational API error class.
 * Operational errors are expected client or business errors whose messages are safe to return.
 * Non-operational errors (isOperational = false) represent unhandled exceptions,
 * internal bugs, or database connection failures whose details must be masked in client responses.
 */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details: unknown;
  readonly isOperational: boolean;

  constructor(
    statusCode = 500,
    code = "INTERNAL_SERVER_ERROR",
    message = "Internal Server Error",
    details: unknown = null,
    isOperational = true
  ) {
    super(message);
    this.name = this.constructor.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = isOperational;
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

export class BadRequestError extends ApiError {
  constructor(message = "Bad Request", details: unknown = null) {
    super(400, "BAD_REQUEST", message, details, true);
  }
}

export class UnauthorizedError extends ApiError {
  constructor(message = "Unauthorized: Authentication required", details: unknown = null) {
    super(401, "UNAUTHORIZED", message, details, true);
  }
}

export class ForbiddenError extends ApiError {
  constructor(message = "Forbidden: Insufficient permissions", details: unknown = null) {
    super(403, "FORBIDDEN", message, details, true);
  }
}

export class NotFoundError extends ApiError {
  constructor(message = "Resource not found", details: unknown = null) {
    super(404, "NOT_FOUND", message, details, true);
  }
}

export class MethodNotAllowedError extends ApiError {
  constructor(message = "Method Not Allowed", details: unknown = null) {
    super(405, "METHOD_NOT_ALLOWED", message, details, true);
  }
}

export class ConflictError extends ApiError {
  constructor(message = "Conflict", details: unknown = null) {
    super(409, "CONFLICT", message, details, true);
  }
}

export class ValidationError extends ApiError {
  constructor(message = "Validation failed", details: unknown = null) {
    super(422, "VALIDATION_ERROR", message, details, true);
  }
}

export class RateLimitError extends ApiError {
  constructor(message = "Too many requests. Please try again later.", details: unknown = null) {
    super(429, "RATE_LIMITED", message, details, true);
  }
}

export class InternalServerError extends ApiError {
  constructor(message = "Internal Server Error", details: unknown = null) {
    super(500, "INTERNAL_SERVER_ERROR", message, details, false);
  }
}

export class DatabaseConnectionError extends ApiError {
  constructor(message = "Database connection failed", details: unknown = null) {
    // Non-operational: ensures sensitive DB strings/credentials are completely masked
    super(500, "DATABASE_ERROR", message, details, false);
  }
}

/**
 * Extracts or generates a correlation / request ID from incoming request headers.
 */
export function getCorrelationId(req?: Request | NextRequest): string {
  if (!req) return crypto.randomUUID();
  const headers = req.headers;
  const candidate =
    headers.get("x-correlation-id") ||
    headers.get("x-request-id") ||
    headers.get("x-amzn-trace-id");
  return candidate || crypto.randomUUID();
}

/**
 * Constructs a standardized JSON error response adhering to the contract:
 * { "error": { "code": string, "message": string, "details": any, "requestId"?: string } }
 */
export function createErrorResponse(
  status: number,
  code: string,
  message: string,
  details: unknown = null,
  requestId?: string,
  headers?: HeadersInit
): NextResponse<StandardApiErrorResponse> {
  const payload: StandardApiErrorResponse = {
    error: {
      code,
      message,
      details: details ?? null,
      ...(requestId ? { requestId, correlation_id: requestId } : {}),
    },
  };

  const responseHeaders = new Headers(headers);
  if (requestId) {
    responseHeaders.set("x-correlation-id", requestId);
    responseHeaders.set("x-request-id", requestId);
  }

  return NextResponse.json(payload, {
    status,
    headers: responseHeaders,
  });
}

/**
 * Safely maps any thrown error into a standardized JSON response.
 * Completely sanitizes unhandled/internal exceptions to prevent leaking stack traces or credentials.
 */
export function toErrorResponse(
  error: unknown,
  req?: Request | NextRequest,
  contextTags?: { runId?: string; userId?: string }
): NextResponse<StandardApiErrorResponse> {
  const requestId = getCorrelationId(req);

  let runId = contextTags?.runId || (req ? req.headers.get("x-run-id") : null);
  const userId = contextTags?.userId || (req ? req.headers.get("x-user-id") : null);

  // If URL has /runs/:runId/ extract runId
  if (!runId && req?.url) {
    const match = req.url.match(/\/runs\/([0-9a-f-]{36})/i);
    if (match) runId = match[1];
  }

  // 1. Operational ApiErrors or known 4xx client errors: Safe to return configured status, code, and message
  if (error instanceof ApiError && error.isOperational) {
    return createErrorResponse(
      error.statusCode,
      error.code,
      error.message,
      error.details,
      requestId
    );
  }

  const errStatus = readProperty(error, "status") || readProperty(error, "statusCode");
  if (typeof errStatus === "number" && errStatus >= 400 && errStatus < 500) {
    const code = readProperty(error, "code");
    const message = readProperty(error, "message");
    const defaultCode = CLIENT_ERROR_CODES[errStatus] ?? "CLIENT_ERROR";
    return createErrorResponse(
      errStatus,
      typeof code === "string" && code ? code : defaultCode,
      typeof message === "string" && message ? message : "Client error",
      readProperty(error, "details"),
      requestId
    );
  }

  // 2. Unhandled or Non-Operational Errors (e.g. DatabaseConnectionError, generic Error):
  // Report to Sentry with correlation tags
  try {
    Sentry.withScope((scope) => {
      scope.setTag("correlation_id", requestId);
      scope.setTag("request_id", requestId);
      if (runId) scope.setTag("run_id", runId);
      if (userId) {
        scope.setTag("user_id", userId);
        scope.setUser({ id: userId });
      }
      Sentry.captureException(error);
    });
  } catch {
    // Sentry capture failure should not block responding
  }

  // Centralized server logging tagged with correlation IDs
  const rawMessage = error instanceof Error ? error.message : String(error);
  const stack = error instanceof Error ? error.stack : undefined;
  console.error(
    `[Unhandled API Error] [requestId=${requestId}] [runId=${runId || "none"}] [userId=${userId || "none"}]: ${rawMessage}`,
    stack ? `\n${stack}` : ""
  );

  // Strictly mask sensitive internal details in response (NEVER leak DB connection strings or raw stack traces)
  return createErrorResponse(
    500,
    "INTERNAL_SERVER_ERROR",
    "Internal Server Error",
    null,
    requestId
  );
}

/**
 * Higher-Order Function wrapping Next.js App Router API route handlers.
 * Ensures consistent error handling, Sentry reporting, and stack trace masking across routes.
 */
export function withErrorHandler<T extends unknown[]>(
  handler: (req: NextRequest, ...args: T) => Promise<Response> | Response
) {
  return async (req: NextRequest, ...args: T): Promise<Response> => {
    try {
      return await handler(req, ...args);
    } catch (error: unknown) {
      const params = readProperty(args[0], "params");
      const resolved = params ? await params : undefined;
      const runId = readProperty(resolved, "runId") || readProperty(resolved, "run_id");
      const userId = readProperty(readProperty(args[0], "user"), "id");

      return toErrorResponse(error, req, {
        runId: typeof runId === "string" ? runId : undefined,
        userId: typeof userId === "string" ? userId : undefined,
      });
    }
  };
}
