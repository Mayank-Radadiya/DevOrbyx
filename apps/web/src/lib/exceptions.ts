import { NextResponse, type NextRequest } from "next/server";
import * as Sentry from "@sentry/nextjs";
import type { StandardApiErrorResponse } from "@devorbyx/shared-types";

/**
 * Base operational API error class.
 * Operational errors are expected client or business errors whose messages are safe to return.
 * Non-operational errors (isOperational = false) represent unhandled exceptions,
 * internal bugs, or database connection failures whose details must be masked in client responses.
 */
export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details: any;
  readonly isOperational: boolean;

  constructor(
    statusCode = 500,
    code = "INTERNAL_SERVER_ERROR",
    message = "Internal Server Error",
    details: any = null,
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
  constructor(message = "Bad Request", details: any = null) {
    super(400, "BAD_REQUEST", message, details, true);
  }
}

export class UnauthorizedError extends ApiError {
  constructor(message = "Unauthorized: Authentication required", details: any = null) {
    super(401, "UNAUTHORIZED", message, details, true);
  }
}

export class ForbiddenError extends ApiError {
  constructor(message = "Forbidden: Insufficient permissions", details: any = null) {
    super(403, "FORBIDDEN", message, details, true);
  }
}

export class NotFoundError extends ApiError {
  constructor(message = "Resource not found", details: any = null) {
    super(404, "NOT_FOUND", message, details, true);
  }
}

export class MethodNotAllowedError extends ApiError {
  constructor(message = "Method Not Allowed", details: any = null) {
    super(405, "METHOD_NOT_ALLOWED", message, details, true);
  }
}

export class ConflictError extends ApiError {
  constructor(message = "Conflict", details: any = null) {
    super(409, "CONFLICT", message, details, true);
  }
}

export class ValidationError extends ApiError {
  constructor(message = "Validation failed", details: any = null) {
    super(422, "VALIDATION_ERROR", message, details, true);
  }
}

export class RateLimitError extends ApiError {
  constructor(message = "Too many requests. Please try again later.", details: any = null) {
    super(429, "RATE_LIMITED", message, details, true);
  }
}

export class InternalServerError extends ApiError {
  constructor(message = "Internal Server Error", details: any = null) {
    super(500, "INTERNAL_SERVER_ERROR", message, details, false);
  }
}

export class DatabaseConnectionError extends ApiError {
  constructor(message = "Database connection failed", details: any = null) {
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
  details: any = null,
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

  const errStatus = (error as any)?.status || (error as any)?.statusCode;
  if (typeof errStatus === "number" && errStatus >= 400 && errStatus < 500) {
    const code =
      (error as any)?.code ||
      (errStatus === 400
        ? "BAD_REQUEST"
        : errStatus === 401
          ? "UNAUTHORIZED"
          : errStatus === 403
            ? "FORBIDDEN"
            : errStatus === 404
              ? "NOT_FOUND"
              : errStatus === 409
                ? "CONFLICT"
                : errStatus === 422
                  ? "VALIDATION_ERROR"
                  : errStatus === 429
                    ? "RATE_LIMITED"
                    : "CLIENT_ERROR");
    const msg = (error as any)?.message || "Client error";
    return createErrorResponse(errStatus, code, msg, (error as any)?.details ?? null, requestId);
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
export function withErrorHandler<T extends any[]>(
  handler: (req: NextRequest, ...args: T) => Promise<Response> | Response
) {
  return async (req: NextRequest, ...args: T): Promise<Response> => {
    try {
      return await handler(req, ...args);
    } catch (error: unknown) {
      let runId: string | undefined;
      let userId: string | undefined;

      // Extract runId or userId from route context arguments if present
      const routeContext = args[0] as any;
      if (routeContext) {
        if (routeContext.params) {
          const resolved = await Promise.resolve(routeContext.params);
          runId = resolved?.runId || resolved?.run_id;
        }
        if (routeContext.user?.id) {
          userId = routeContext.user.id;
        }
      }

      return toErrorResponse(error, req, { runId, userId });
    }
  };
}
