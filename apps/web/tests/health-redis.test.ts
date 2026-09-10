import { describe, expect, it, mock, spyOn } from "bun:test";
import { db } from "@/db";

// Mock ioredis so the test reliably asserts 200 OK without depending on external infrastructure
mock.module("ioredis", () => ({
  Redis: class {
    on() {}
    async connect() {}
    async ping() {
      return "PONG";
    }
    disconnect() {}
  },
}));

import { GET as healthGet } from "@/app/api/health/route";
import { GET as redisGet } from "@/app/api/health/redis/route";

describe("health endpoints", () => {
  it("reports web service ok on /api/health", async () => {
    spyOn(db, "execute").mockResolvedValue([] as never);
    const res = await healthGet();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.status).toBe("ok");
    expect(body.service).toBe("web");
  });

  it("probes redis on /api/health/redis and reports ok upstream", async () => {
    const res = await redisGet();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.status).toBe("ok");
    expect(body.service).toBe("redis");
    expect(body.ping).toBe("PONG");
  }, 10000);
});
