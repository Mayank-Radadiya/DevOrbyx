import { Redis } from "ioredis";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Reports Redis connectivity without exposing connection details. */
export async function GET() {
  const url = process.env.REDIS_URL || "redis://localhost:6379";
  const redis = new Redis(url, {
    connectTimeout: 500,
    lazyConnect: true,
    maxRetriesPerRequest: 0,
    enableOfflineQueue: false,
    retryStrategy: () => null,
  });

  redis.on("error", () => {});

  try {
    const connectPromise = async () => {
      await redis.connect();
      return await redis.ping();
    };
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("redis unreachable")), 500)
    );
    const pong = await Promise.race([connectPromise(), timeoutPromise]);
    return NextResponse.json({ status: "ok", service: "redis", ping: pong });
  } catch (error) {
    console.error("[Redis health] Connectivity check failed", error);
    return NextResponse.json(
      {
        status: "error",
        service: "redis",
        message: "redis unreachable",
      },
      { status: 502 }
    );
  } finally {
    try {
      redis.disconnect();
    } catch {
      // ignore
    }
  }
}
