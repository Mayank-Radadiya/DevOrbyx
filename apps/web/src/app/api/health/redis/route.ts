import { Redis } from "ioredis";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// Probes Redis (Task 5: web must be able to reach the shared Redis service).
// Ponytail: opens a short-lived connection per probe — no shared singleton,
// add an app-wide client when real caching lands.
export async function GET() {
  const url = process.env.REDIS_URL || "redis://localhost:6379";
  const redis = new Redis(url, {
    connectTimeout: 2000,
    lazyConnect: true,
    maxRetriesPerRequest: 1,
  });

  try {
    await redis.connect();
    const pong = await redis.ping();
    return NextResponse.json({ status: "ok", service: "redis", ping: pong });
  } catch (err) {
    return NextResponse.json(
      {
        status: "error",
        service: "redis",
        message: err instanceof Error ? err.message : "redis unreachable",
      },
      { status: 502 }
    );
  } finally {
    redis.disconnect();
  }
}
