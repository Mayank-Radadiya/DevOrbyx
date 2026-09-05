import { describe, expect, it, mock, spyOn, afterEach } from "bun:test";

// Controllable fake: ping resolves unless redisState.pingError is set.
const redisState = { pingError: null as Error | null };

mock.module("ioredis", () => ({
  Redis: class {
    on() {}
    async connect() {
      if (redisState.pingError) throw redisState.pingError;
    }
    async ping() {
      if (redisState.pingError) throw redisState.pingError;
      return "PONG";
    }
    disconnect() {}
  },
}));

// Import AFTER mock.module so the route picks up the fake.
const { GET } = await import("../src/app/api/health/route");
import { db } from "@/db";

afterEach(() => {
  redisState.pingError = null;
  mock.restore();
});

describe("GET /api/health (deep checks)", () => {
  it("returns 200 with db+redis ok when both probes pass", async () => {
    spyOn(db, "execute").mockResolvedValue([] as never);
    const res = await GET();
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("ok");
    expect(body.db).toBe("ok");
    expect(body.redis).toBe("ok");
  });

  it("returns 503 with db error and no leak when the database is down", async () => {
    spyOn(db, "execute").mockRejectedValue(new Error("connect ECONNREFUSED 127.0.0.1:5432"));
    const res = await GET();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.status).toBe("error");
    expect(body.db).toBe("error");
    expect(body.redis).toBe("ok");
    const raw = JSON.stringify(body);
    expect(raw).not.toContain("postgres");
    expect(raw).not.toContain("ECONNREFUSED");
    expect(raw).not.toContain("127.0.0.1");
  });

  it("returns 503 with redis error and no leak when redis is down", async () => {
    spyOn(db, "execute").mockResolvedValue([] as never);
    redisState.pingError = new Error("Redis connection refused");
    const res = await GET();
    expect(res.status).toBe(503);
    const body = await res.json();
    expect(body.status).toBe("error");
    expect(body.db).toBe("ok");
    expect(body.redis).toBe("error");
    const raw = JSON.stringify(body);
    expect(raw).not.toContain("redis://");
    expect(raw).not.toContain("connection refused");
  });
});
