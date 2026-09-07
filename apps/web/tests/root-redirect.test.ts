import { describe, expect, it } from "bun:test";
import { NextRequest } from "next/server";
import { proxy } from "../src/proxy";

describe("Task 176: Root Redirect", () => {
  it("returns 200 for unauthenticated request to /", async () => {
    const req = new NextRequest("http://localhost:3000/");
    const res = await proxy(req);
    expect(res.status).toBe(200);
    expect(res.headers.get("location")).toBeNull();
  });

  it("redirects authenticated request on / to /dashboard (307/308)", async () => {
    const req = new NextRequest("http://localhost:3000/", {
      headers: { cookie: "better-auth.session_token=valid-test-session-token" },
    });
    const res = await proxy(req);
    expect([307, 308]).toContain(res.status);
    expect(res.headers.get("location")).toContain("/dashboard");
  });
});
