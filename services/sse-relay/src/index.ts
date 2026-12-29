import Redis from "ioredis";
import { jwtVerify } from "jose";
import * as Sentry from "@sentry/node";
import type { HealthResponse } from "@devorbyx/shared-types";

const port = Number(process.env.PORT || (process.env.NODE_ENV === "test" ? 0 : 4001));
const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";
const SSE_TOKEN_SECRET = process.env.SSE_TOKEN_SECRET?.trim();
const ALLOWED_ORIGIN =
  process.env.ALLOWED_ORIGIN ||
  process.env.NEXT_PUBLIC_APP_URL ||
  (process.env.NODE_ENV === "production" ? "https://app.devorbit.io" : "http://localhost:3000");

const HEARTBEAT_MS = 15_000;
const TOKEN_TTL_SECONDS = 300;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

const SENTRY_DSN = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN;

if (SENTRY_DSN) {
  Sentry.init({
    dsn: SENTRY_DSN,
    environment: process.env.ENVIRONMENT || process.env.NODE_ENV || "development",
    tracesSampleRate: process.env.NODE_ENV === "production" ? 0.1 : 1.0,
    beforeSend(event) {
      // Scrub sensitive headers (Authorization, Cookie, Secrets)
      if (event.request?.headers) {
        for (const key of Object.keys(event.request.headers)) {
          if (/auth|cookie|token|secret|key/i.test(key)) {
            event.request.headers[key] = "[FILTERED]";
          }
        }
      }
      return event;
    },
  });
}

// Global safety net for unhandled asynchronous errors
process.on("uncaughtException", (err) => {
  console.error("[sse-relay] uncaughtException:", err);
  if (SENTRY_DSN) {
    Sentry.captureException(err);
  }
});

process.on("unhandledRejection", (reason) => {
  console.error("[sse-relay] unhandledRejection:", reason);
  if (SENTRY_DSN) {
    Sentry.captureException(reason);
  }
});

const secretKey = SSE_TOKEN_SECRET ? new TextEncoder().encode(SSE_TOKEN_SECRET) : null;

// Dedicated connection for pub/sub (a conn in subscriber mode can't run commands).
const redisOptions = {
  lazyConnect: true as const,
  retryStrategy: (times: number) => Math.min(times * 1_000, 30_000),
};
const sub = new Redis(REDIS_URL, { ...redisOptions, maxRetriesPerRequest: null });
const cmd = new Redis(REDIS_URL, { ...redisOptions, maxRetriesPerRequest: 1 });

// ioredis emits bare "error" events; without listeners an emit crashes the process.
sub.on("error", (err) => console.error("[sse-relay] redis sub error:", err.message));
cmd.on("error", (err) => console.error("[sse-relay] redis cmd error:", err.message));

export interface Client {
  runId: string;
  orgId: string;
  write: (chunk: string) => void;
  close: () => void;
}

export const clients = new Map<Client, string>(); // client -> channel

let subscribed = false;

async function start() {
  await sub.connect();
  await sub.psubscribe("run:*:events");
  subscribed = true;
  console.log("[sse-relay] psubscribed to run:*:events");

  // ioredis normally restores pattern subscriptions on reconnect; re-issue
  // explicitly so restoration never depends on driver internals.
  sub.on("reconnecting", () => {
    console.warn("[sse-relay] redis connection lost, reconnecting...");
  });
  sub.on("ready", () => {
    if (!subscribed) return;
    sub
      .psubscribe("run:*:events")
      .catch((err) => console.error("[sse-relay] re-psubscribe failed:", err.message));
    console.log("[sse-relay] redis ready, patterns restored");
  });
  sub.on("close", () => console.warn("[sse-relay] redis connection closed"));

  sub.on("pmessage", (_pattern, channel, message) => {
    let frame: unknown;
    try {
      frame = JSON.parse(message);
    } catch {
      return;
    }

    // The producer uses run-only Redis channels. Match the row's full scope
    // against the signed subscription before forwarding it.
    if (typeof frame !== "object" || !frame || !("run_id" in frame) || !("org_id" in frame)) {
      return;
    }

    for (const [client, subscribedChannel] of clients) {
      if (
        subscribedChannel !== channel ||
        frame.run_id !== client.runId ||
        frame.org_id !== client.orgId
      ) {
        continue;
      }
      try {
        client.write(`data: ${JSON.stringify(frame)}\n\n`);
      } catch {
        client.close();
      }
    }
  });
}

async function checkRedis(timeoutMs: number): Promise<boolean> {
  try {
    const ping = (async () => {
      // ioredis connect() resolves immediately if already connected.
      await cmd.connect().catch(() => {});
      await cmd.ping();
    })();
    const timeout = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("redis timed out")), timeoutMs)
    );
    await Promise.race([ping, timeout]);
    return true;
  } catch {
    return false;
  }
}

/** Returns the relay error envelope and correlates the response with the request. */
export function makeErrorResponse(
  status: number,
  code: string,
  message: string,
  details: unknown = null,
  requestId?: string
): Response {
  return Response.json(
    {
      error: {
        code,
        message,
        details: details ?? null,
        ...(requestId ? { requestId, correlation_id: requestId } : {}),
      },
    },
    {
      status,
      headers: {
        "Content-Type": "application/json",
        ...(requestId ? { "X-Correlation-ID": requestId, "X-Request-ID": requestId } : {}),
      },
    }
  );
}

export const server = Bun.serve({
  port,
  async fetch(req) {
    const correlationId =
      req.headers.get("x-correlation-id") || req.headers.get("x-request-id") || crypto.randomUUID();

    try {
      const url = new URL(req.url);

      if (url.pathname === "/health") {
        const ok = await checkRedis(2000);
        const healthy = ok && subscribed;
        const response: HealthResponse = {
          status: healthy ? "ok" : "error",
          service: "sse-relay",
          redis: ok ? "PONG" : "error",
          details: { subscribed },
          timestamp: new Date().toISOString(),
        };
        return Response.json(response, { status: healthy ? 200 : 503 });
      }

      if (url.pathname === "/health/redis") {
        const ok = await checkRedis(2000);
        if (!ok) {
          return makeErrorResponse(
            503,
            "SERVICE_UNAVAILABLE",
            "Redis connection unavailable",
            null,
            correlationId
          );
        }
        const response: HealthResponse = {
          status: "ok",
          service: "sse-relay",
          redis: "PONG",
          timestamp: new Date().toISOString(),
        };
        return Response.json(response);
      }

      if (url.pathname === "/events") {
        const runId = url.searchParams.get("runId")?.toLowerCase();
        const token = url.searchParams.get("token") || "";

        if (!isUuid(runId)) {
          return makeErrorResponse(400, "INVALID_RUN_ID", "invalid runId", null, correlationId);
        }
        if (!secretKey) {
          return makeErrorResponse(
            503,
            "RELAY_NOT_CONFIGURED",
            "relay not configured",
            null,
            correlationId
          );
        }
        let orgId: string;
        let expiresAt: number;
        try {
          const { payload } = await jwtVerify(token, secretKey, {
            algorithms: ["HS256"],
            requiredClaims: ["exp", "runId", "orgId"],
            maxTokenAge: TOKEN_TTL_SECONDS,
          });
          if (
            !isUuid(payload.orgId) ||
            !isUuid(payload.runId) ||
            typeof payload.exp !== "number" ||
            typeof payload.iat !== "number"
          ) {
            throw new Error("Invalid relay token scope or lifetime");
          }
          if (payload.runId.toLowerCase() !== runId) {
            return makeErrorResponse(403, "FORBIDDEN", "token/run mismatch", null, correlationId);
          }
          orgId = payload.orgId.toLowerCase();
          expiresAt = Math.min(payload.exp, payload.iat + TOKEN_TTL_SECONDS) * 1000;
        } catch {
          return makeErrorResponse(
            401,
            "UNAUTHORIZED",
            "invalid or expired token",
            null,
            correlationId
          );
        }

        const channel = `run:${runId}:events`;
        let closeSubscription: (() => void) | undefined;

        const stream = new ReadableStream({
          start(controller) {
            const encoder = new TextEncoder();
            const client: Client = {
              runId,
              orgId,
              write: (chunk) => {
                try {
                  controller.enqueue(encoder.encode(chunk));
                } catch {
                  // Graceful disconnect handling
                  client.close();
                }
              },
              close: () => {
                clearInterval(heartbeat);
                clearTimeout(expiry);
                clients.delete(client);
                try {
                  controller.close();
                } catch {
                  /* already closed */
                }
              },
            };
            closeSubscription = client.close;
            clients.set(client, channel);
            const heartbeat = setInterval(
              () => client.write(`: heartbeat ${Date.now()}\n\n`),
              HEARTBEAT_MS
            );
            // Reconnection requires a fresh membership check at the token endpoint.
            const expiry = setTimeout(client.close, expiresAt - Date.now());
            client.write(`retry: 3000\n\n: connected ${new Date().toISOString()}\n\n`);
          },
          cancel() {
            closeSubscription?.();
          },
        });

        return new Response(stream, {
          headers: {
            "Content-Type": "text/event-stream",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
            "X-Accel-Buffering": "no",
            "X-Correlation-ID": correlationId,
          },
        });
      }

      return makeErrorResponse(404, "NOT_FOUND", "Not Found", null, correlationId);
    } catch (err: unknown) {
      console.error(`[sse-relay] unhandled request exception [${correlationId}]:`, err);
      if (SENTRY_DSN) {
        Sentry.withScope((scope) => {
          scope.setTag("correlation_id", correlationId);
          Sentry.captureException(err);
        });
      }
      return makeErrorResponse(
        500,
        "INTERNAL_SERVER_ERROR",
        "Internal Server Error",
        null,
        correlationId
      );
    }
  },
});

export { start };

if (process.env.NODE_ENV !== "test") {
  start().catch((err) => {
    console.error("[sse-relay] failed to subscribe:", err);
    if (SENTRY_DSN) {
      Sentry.captureException(err);
    }
    process.exit(1);
  });
  console.log(`[sse-relay] listening on http://localhost:${server.port}`);
}
