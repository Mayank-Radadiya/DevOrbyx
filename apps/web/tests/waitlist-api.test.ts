import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { POST } from "../src/app/api/waitlist/route";
import { db } from "../src/db";
import { resetRateLimitStore } from "../src/lib/rate-limit";

const dbMock = db as unknown as Record<string, any>;

describe("Task 177: Waitlist lead capture API (POST /api/waitlist)", () => {
  const originalEnv = { ...process.env };
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  function stubDbInsert(impl?: (val: any) => unknown) {
    const insertSpy = spyOn(dbMock, "insert").mockImplementation(() => {
      return {
        values: (val: any) => ({
          onConflictDoNothing: () =>
            impl ? impl(val) : Promise.resolve([{ id: "wait-uuid-1", email: val?.email }]),
        }),
      } as any;
    });
    activeSpies.push(insertSpy);
    return insertSpy;
  }

  function createRequest(body: unknown, ip = "9.9.9.9"): NextRequest {
    return new NextRequest("http://localhost:3000/api/waitlist", {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
      body: JSON.stringify(body),
    });
  }

  beforeEach(() => {
    process.env = { ...originalEnv };
    resetRateLimitStore();
    stubDbInsert();
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
    process.env = { ...originalEnv };
    resetRateLimitStore();
  });

  it("stores a valid email and returns generic success", async () => {
    const insertSpy = dbMock.insert as unknown as { mock: { calls: unknown[][] } };
    const res = await POST(createRequest({ email: "founder@acme.io", source: "hero_banner" }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.message).toContain("Thanks for joining");
    expect(Object.keys(data).sort()).toEqual(["message", "success"]);
    expect(insertSpy.mock.calls.length).toBeGreaterThan(0);
  });

  it("returns 400 for an invalid email", async () => {
    const res = await POST(createRequest({ email: "not-an-email" }));
    expect(res.status).toBe(400);
  });

  it("returns generic success on duplicate without crashing (enumeration defense)", async () => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
    stubDbInsert(() => {
      const err = new Error(
        'duplicate key value violates unique constraint "waitlist_entries_email_unique"'
      );
      throw err;
    });

    const res = await POST(createRequest({ email: "founder@acme.io" }));
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(JSON.stringify(data)).not.toContain("already exists");
  });

  it("honeypot: returns 200 but never touches the database", async () => {
    const insertSpy = dbMock.insert as unknown as { mock: { calls: unknown[][] } };
    const callsBefore = insertSpy.mock.calls.length;
    const res = await POST(
      createRequest({ email: "bot@spam.io", source: "hero_banner", website: "http://spam.io" })
    );
    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(insertSpy.mock.calls.length).toBe(callsBefore);
  });

  it("rate limits: 5 per IP per hour, 429 on 6th", async () => {
    for (let i = 0; i < 5; i++) {
      const res = await POST(createRequest({ email: `user${i}@acme.io` }, "8.8.8.8"));
      expect(res.status).toBe(200);
    }
    const sixth = await POST(createRequest({ email: "user6@acme.io" }, "8.8.8.8"));
    expect(sixth.status).toBe(429);
    expect(sixth.headers.get("Retry-After")).toBeTruthy();
  });
});
