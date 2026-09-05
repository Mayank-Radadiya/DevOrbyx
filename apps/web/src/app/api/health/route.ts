import { sql } from "drizzle-orm";
import { Redis } from "ioredis";
import { NextResponse } from "next/server";
import { db } from "@/db";

export const dynamic = "force-dynamic";

const HEALTH_TIMEOUT_MS = 2500;

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  const timeout = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error(`${label} timed out`)), ms)
  );
  return Promise.race([promise, timeout]);
}

async function checkDb(): Promise<boolean> {
  try {
    await withTimeout(db.execute(sql`SELECT 1`), HEALTH_TIMEOUT_MS, "db");
    return true;
  } catch {
    return false;
  }
}

async function checkRedis(): Promise<boolean> {
  const url = process.env.REDIS_URL || "redis://localhost:6379";
  const redis = new Redis(url, {
    connectTimeout: 1000,
    lazyConnect: true,
    maxRetriesPerRequest: 0,
    enableOfflineQueue: false,
    retryStrategy: () => null,
  });
  redis.on("error", () => {});
  try {
    await withTimeout(
      (async () => {
        await redis.connect();
        await redis.ping();
      })(),
      HEALTH_TIMEOUT_MS,
      "redis"
    );
    return true;
  } catch {
    return false;
  } finally {
    try {
      redis.disconnect();
    } catch {
      // ignore
    }
  }
}

export async function GET() {
  const [dbOk, redisOk] = await Promise.all([checkDb(), checkRedis()]);
  const ok = dbOk && redisOk;
  return NextResponse.json(
    {
      status: ok ? "ok" : "error",
      service: "web",
      db: dbOk ? "ok" : "error",
      redis: redisOk ? "ok" : "error",
      timestamp: new Date().toISOString(),
    },
    { status: ok ? 200 : 503 }
  );
}
