import Redis from "ioredis";
import { jwtVerify } from "jose";
import type { HealthResponse } from "@devorbyx/shared-types";

const port = Number(process.env.PORT || 4001);
const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";
const SSE_TOKEN_SECRET = process.env.SSE_TOKEN_SECRET || "";
const ALLOWED_ORIGIN = process.env.ALLOWED_ORIGIN || "http://localhost:3000";
const HEARTBEAT_MS = 15_000;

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

interface Client {
  runId: string;
  write: (chunk: string) => void;
  close: () => void;
}

const clients = new Map<Client, string>(); // client -> channel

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
    for (const [client, ch] of clients) {
      if (ch === channel) {
        try {
          client.write(`data: ${message}\n\n`);
        } catch {
          clients.delete(client);
        }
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

const server = Bun.serve({
  port,
  async fetch(req) {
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
        return Response.json({ status: "error", service: "sse-relay" }, { status: 503 });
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
      const runId = url.searchParams.get("runId") || "";
      const token = url.searchParams.get("token") || "";

      if (!runId || !/^[0-9a-f-]{36}$/i.test(runId)) {
        return Response.json({ error: "invalid runId" }, { status: 400 });
      }
      if (!secretKey) {
        return Response.json({ error: "relay not configured" }, { status: 503 });
      }
      try {
        const { payload } = await jwtVerify(token, secretKey);
        if (payload.runId !== runId) {
          return Response.json({ error: "token/run mismatch" }, { status: 403 });
        }
      } catch {
        return Response.json({ error: "invalid or expired token" }, { status: 401 });
      }

      const channel = `run:${runId}:events`;
      let heartbeat: ReturnType<typeof setInterval> | undefined;

      const stream = new ReadableStream({
        start(controller) {
          const encoder = new TextEncoder();
          const client: Client = {
            runId,
            write: (chunk) => controller.enqueue(encoder.encode(chunk)),
            close: () => {
              clearInterval(heartbeat);
              clients.delete(client);
              try {
                controller.close();
              } catch {
                /* already closed */
              }
            },
          };
          clients.set(client, channel);
          controller.enqueue(
            encoder.encode(`retry: 3000\n\n: connected ${new Date().toISOString()}\n\n`)
          );
          heartbeat = setInterval(() => {
            try {
              client.write(`: heartbeat ${Date.now()}\n\n`);
            } catch {
              client.close();
            }
          }, HEARTBEAT_MS);
        },
        cancel() {
          for (const [client, ch] of clients) {
            if (ch === channel && client.runId === runId) client.close();
          }
        },
      });

      return new Response(stream, {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
          "Access-Control-Allow-Origin": ALLOWED_ORIGIN,
          "X-Accel-Buffering": "no",
        },
      });
    }

    return new Response("Not Found", { status: 404 });
  },
});

start().catch((err) => {
  console.error("[sse-relay] failed to subscribe:", err);
  process.exit(1);
});

console.log(`[sse-relay] listening on http://localhost:${server.port}`);
