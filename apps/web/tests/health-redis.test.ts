import { afterEach, describe, expect, it, mock } from "bun:test";

const execute = mock(async (): Promise<unknown> => []);
const ping = mock(async () => "PONG");
mock.module("@/db", () => ({ db: { execute } }));
mock.module("ioredis", () => ({
  Redis: class {
    on() {}
    async connect() {}
    ping = ping;
    disconnect() {}
  },
}));

import { GET as healthGet } from "@/app/api/health/route";
import { GET as redisGet } from "@/app/api/health/redis/route";

afterEach(() => {
  execute.mockClear();
  ping.mockClear();
});

describe("public health endpoints", () => {
  it("returns only public service indicators when dependencies are healthy", async () => {
    const res = await healthGet();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: "ok",
      service: "web",
      db: "ok",
      redis: "ok",
      timestamp: expect.any(String),
    });
  });

  it("returns only public service indicators when dependencies fail", async () => {
    execute.mockRejectedValueOnce(new Error("private database diagnostic"));
    ping.mockRejectedValueOnce(new Error("private Redis diagnostic"));
    const res = await healthGet();
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      status: "error",
      service: "web",
      db: "error",
      redis: "error",
      timestamp: expect.any(String),
    });
  });

  it("reports Redis readiness without private fields", async () => {
    const res = await redisGet();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", service: "redis", ping: "PONG" });
  });

  it("keeps private Redis diagnostics out of error responses", async () => {
    ping.mockRejectedValueOnce(new Error("connect ECONNREFUSED redis.private.unit.test:6379"));
    const res = await redisGet();
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      status: "error",
      service: "redis",
      message: "redis unreachable",
    });
  });
});
