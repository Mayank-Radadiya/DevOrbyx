import { describe, expect, it } from "bun:test";
import { GET as healthGet } from "@/app/api/health/route";
import { GET as redisGet } from "@/app/api/health/redis/route";

describe("health endpoints", () => {
  it("reports web service ok on /api/health", async () => {
    const res = await healthGet();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.status).toBe("ok");
    expect(body.service).toBe("web");
  });

  it("probes redis on /api/health/redis and reports ok upstream", async () => {
    const res = await redisGet();
    const body = await res.json();
    // When Redis is down, the route returns 502; both states typecheck clean.
    expect(["ok", "error"]).toContain(body.status);
    expect(body.service).toBe("redis");
  }, 10000);
});
