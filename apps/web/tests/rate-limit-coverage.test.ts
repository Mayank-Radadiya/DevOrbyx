import { beforeEach, expect, it } from "bun:test";
import { NextRequest } from "next/server";
import { rateLimit, resetRateLimitStore } from "../src/lib/rate-limit";

beforeEach(resetRateLimitStore);

const repo = "/api/orgs/acme/repos/project";
const now = 100_000;

function request(path: string, method: string, headers: Record<string, string> = {}) {
  return new NextRequest("https://example.test" + path, {
    method,
    headers: { "x-forwarded-for": "198.51.100.11", ...headers },
  });
}

it("shares the IP auth budget with CLI token verification", async () => {
  for (let i = 0; i < 5; i++) {
    expect((await rateLimit(request("/api/auth/login", "POST"), { now })).allowed).toBe(true);
  }
  const result = await rateLimit(request("/api/v1/auth/verify", "GET"), { now });
  expect(result.allowed).toBe(false);
  expect(result.retryAfter).toBe(12);
});

it.each(["/api/slack/actions", "/api/slack/commands", "/api/slack/events"])(
  "bounds %s by source even when delivery signatures differ",
  async (path) => {
    const send = (i: number) =>
      rateLimit(request(path, "POST", { "x-slack-signature": "delivery-" + i }), { now });
    for (let i = 0; i < 100; i++) expect((await send(i)).allowed).toBe(true);
    expect((await send(100)).allowed).toBe(false);
  }
);

it.each([
  ["POST", repo + "/runs/id/plan/edit", 10],
  ["POST", repo + "/runs/id/plan/regenerate", 10],
  ["POST", repo + "/chat", 10],
  ["POST", "/api/repos/project/ask", 10],
  ["POST", "/api/repos/project/docs/generate", 10],
  ["POST", "/api/v1/scan/local", 10],
  ["POST", repo + "/index", 10],
  ["POST", "/api/repos/project/ingest", 10],
  ["POST", "/api/v1/orgs/acme/repos/project/sync", 10],
  ["POST", repo + "/remediations", 10],
  ["POST", repo + "/remediations/id/retry", 10],
  ["POST", "/api/user/privacy/export", 5],
  ["GET", "/api/orgs/acme/audit-export", 5],
  ["GET", "/api/orgs/acme/audit-logs/export", 5],
  ["POST", "/api/invites/token/accept", 5],
  ["POST", "/api/intake/id/draft", 5],
  ["POST", "/api/intake/id/confirm", 5],
] as const)("limits %s %s without exhausting normal navigation", async (method, path, capacity) => {
  const headers = { cookie: "better-auth.session_token=session" };
  const send = () => rateLimit(request(path, method, headers), { now });
  for (let i = 0; i < capacity; i++) expect((await send()).allowed).toBe(true);
  expect((await send()).allowed).toBe(false);
  const navigation = await rateLimit(request("/dashboard", "GET", headers), { now });
  expect(navigation.allowed).toBe(true);
});

it("keeps status queries and session management on the general tier", async () => {
  for (const [path, method] of [
    [repo + "/index", "GET"],
    [repo + "/chat/sessions", "POST"],
  ]) {
    expect((await rateLimit(request(path, method), { now })).tier).toBe("general");
  }
});

it("limits auth requests when the proxy has no client address", async () => {
  const req = new NextRequest("https://example.test/api/auth/login", { method: "POST" });
  for (let i = 0; i < 5; i++) expect((await rateLimit(req, { now })).allowed).toBe(true);
  expect((await rateLimit(req, { now })).allowed).toBe(false);
});

it("preserves the joint burst limit for plan generation and run dispatch", async () => {
  const headers = { cookie: "better-auth.session_token=session" };
  for (let i = 0; i < 10; i++) {
    const plan = request(repo + "/issues/id/plan", "POST", headers);
    expect((await rateLimit(plan, { now })).allowed).toBe(true);
  }
  expect((await rateLimit(request(repo + "/runs", "POST", headers), { now })).allowed).toBe(false);
});

it("retains the IP budget on machine sync requests without a user session", async () => {
  const sync = request("/api/v1/orgs/acme/repos/project/sync", "POST");
  for (let i = 0; i < 10; i++) expect((await rateLimit(sync, { now })).allowed).toBe(true);
  expect((await rateLimit(sync, { now })).allowed).toBe(false);
});
