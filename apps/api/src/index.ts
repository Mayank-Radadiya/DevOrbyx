// DevOrbyx heavy backend (Bun).
// Scaffold only: health probe + server shell. Routes/orchestration to be filled in.

import Redis from "ioredis";

const port = Number(process.env.PORT_API ?? 4000);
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
      return Response.json({ status: "ok", service: "api" });
    }

    if (url.pathname === "/health/redis") {
      try {
        await redis.connect();
        const pong = await redis.ping();
        redis.disconnect();
        return Response.json({ status: "ok", redis: pong });
      } catch (err: any) {
        return Response.json(
          { status: "error", error: err.message },
          { status: 500 }
        );
      }
    }

    return new Response("Not Found", { status: 404 });
  },
});

console.log(`[api] listening on http://localhost:${server.port}`);