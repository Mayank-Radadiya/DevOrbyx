import Redis from "ioredis";
import type { HealthResponse } from "@devorbyx/shared-types";

const port = Number(process.env.PORT || 4001);
const REDIS_URL = process.env.REDIS_URL || "redis://localhost:6379";

const redis = new Redis(REDIS_URL, {
  lazyConnect: true,
  maxRetriesPerRequest: 1,
});

const server = Bun.serve({
  port,
  async fetch(req) {
    const url = new URL(req.url);

    if (url.pathname === "/health") {
      const response: HealthResponse = {
        status: "ok",
        service: "sse-relay",
        timestamp: new Date().toISOString(),
      };
      return Response.json(response);
    }

    if (url.pathname === "/health/redis") {
      try {
        await redis.connect();
        const pong = await redis.ping();
        redis.disconnect();
        const response: HealthResponse = {
          status: "ok",
          service: "sse-relay",
          redis: pong,
          timestamp: new Date().toISOString(),
        };
        return Response.json(response);
      } catch (err: unknown) {
        const errorMessage = err instanceof Error ? err.message : String(err);
        return Response.json(
          { status: "error", service: "sse-relay", details: { error: errorMessage } },
          { status: 500 }
        );
      }
    }

    // Placeholder for SSE subscription endpoint (to be implemented in Task 102)
    if (url.pathname === "/events") {
      return new Response(
        "SSE Relay Service Active. Event streams will be available in Task 102.",
        {
          status: 200,
          headers: { "Content-Type": "text/plain" },
        }
      );
    }

    return new Response("Not Found", { status: 404 });
  },
});

console.log(`[sse-relay] listening on http://localhost:${server.port}`);
