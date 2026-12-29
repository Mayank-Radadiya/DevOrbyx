import { describe, expect, it, spyOn, beforeEach, afterEach, mock } from "bun:test";
import { NextRequest } from "next/server";
import { POST } from "../src/app/api/internal/feedback/route";
import { auth } from "../src/lib/auth";
import * as githubLib from "../src/lib/github";
import { db } from "../src/db";
import { resetRateLimitStore } from "../src/lib/rate-limit";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;
const dbMock = db as unknown as Record<string, any>;

const userId = "f3333333-3333-4333-8333-333333333333";
const mockUser = { id: userId, email: "dev@acme.io", name: "acmedev" };
const mockSession = { user: mockUser, session: { id: "sess_f" } };

const VALID_BODY = {
  category: "bug",
  title: "Sidebar collapses on refresh",
  description: "The workspace sidebar loses its expanded state after every page refresh.",
  includeDebugInfo: false,
};

/**
 * Universal thenable Drizzle-style chain: every builder method returns the
 * chain itself; the first await consumes the next queued rows array.
 * Supports select().from().where().limit(), .where().orderBy().limit(), etc.
 */
function buildThenableChain(rowsQueue: unknown[][]) {
  let rows: unknown[] | null = null;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const hybrid: Record<string, any> = {};
  for (const m of ["from", "innerJoin", "where", "orderBy", "limit", "offset"]) {
    hybrid[m] = () => hybrid;
  }
  hybrid.then = (onFulfilled?: (v: unknown[]) => unknown, onRejected?: (e: unknown) => unknown) => {
    if (rows === null) {
      rows = rowsQueue.shift() ?? [];
    }
    return Promise.resolve(rows).then(onFulfilled, onRejected);
  };
  return hybrid as Record<string, unknown> & PromiseLike<unknown[]>;
}

describe("Task 91: Developer Feedback API (/api/internal/feedback)", () => {
  const originalEnv = { ...process.env };
  let activeSpies: Array<{ mockRestore: () => void }> = [];

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.FEEDBACK_REPO_FULL_NAME = "devorbit/feedback";
    process.env.FEEDBACK_INSTALLATION_ID = "998877";
    resetRateLimitStore();
  });

  afterEach(() => {
    activeSpies.forEach((s) => s.mockRestore());
    activeSpies = [];
    process.env = { ...originalEnv };
    resetRateLimitStore();
  });

  function stubDb(rowsQueue: unknown[][]) {
    const dbSpy = spyOn(dbMock, "select").mockImplementation(
      () => buildThenableChain(rowsQueue) as unknown as Record<string, unknown>
    );
    activeSpies.push(dbSpy);
  }

  function stubOctokit() {
    const createIssue = mock(async (args: any) => ({
      data: { number: 7, html_url: `https://github.com/devorbit/feedback/issues/7`, ...args },
    }));
    const octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockReturnValue({
      rest: { issues: { create: createIssue } },
    } as never);
    activeSpies.push(octokitSpy);
    return { octokitSpy, createIssue };
  }

  function createRequest(body: unknown): NextRequest {
    return new NextRequest("http://localhost:3000/dashboard/acme/repos/web-app", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  it("returns 401 Unauthorized if caller is unauthenticated", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(null);
    activeSpies.push(authSpy);

    const res = await POST(createRequest(VALID_BODY), {} as never);
    expect(res.status).toBe(401);
    const data = await res.json();
    expect(data.error).toBeDefined();
  });

  it("returns 400 Bad Request for an invalid payload structure", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(mockSession);
    activeSpies.push(authSpy);

    const res = await POST(
      createRequest({ category: "hotdog", title: "", description: "too short" }),
      {} as never
    );
    expect(res.status).toBe(400);
    const data = await res.json();
    expect(data.error).toContain("Invalid payload structure");
  });

  it("Context Injection Test: GitHub issue body contains category, page path, and resolved org context", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(mockSession);
    activeSpies.push(authSpy);

    stubDb([
      [{ id: "org-uuid-9", slug: "acme" }], // orgs lookup
      [{ id: "repo-uuid-5", fullName: "acme/web-app" }], // repos lookup
    ]);
    const { createIssue } = stubOctokit();

    const req = createRequest({ ...VALID_BODY, currentPath: "/dashboard/acme/repos/web-app" });
    const res = await POST(req, {} as never);

    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.success).toBe(true);
    expect(data.issueNumber).toBe(7);

    const args = createIssue.mock.calls[0][0];
    expect(args.owner).toBe("devorbit");
    expect(args.repo).toBe("feedback");
    expect(args.title).toBe("[feedback:bug] Sidebar collapses on refresh");
    expect(args.labels).toEqual(["feedback", "bug"]);

    // Context injection assertions per task brief
    expect(args.body).toContain("/dashboard/acme/repos/web-app");
    expect(args.body).toContain("acme");
    expect(args.body).toContain("dev@acme.io");
    expect(args.body).toContain("@acmedev");
    expect(args.body).toContain(userId);
    expect(args.body).toContain("The workspace sidebar loses its expanded state");
  });

  it("omits resolved organization context for a non-member", async () => {
    activeSpies.push(spyOn(authApi, "getSession").mockResolvedValue(mockSession));
    stubDb([]);
    const { createIssue } = stubOctokit();

    const res = await POST(
      createRequest({ ...VALID_BODY, currentPath: "/dashboard/other/repos/api" })
    );

    expect(res.status).toBe(201);
    expect(createIssue.mock.calls[0][0].body).not.toContain("**Organization:**");
    expect(createIssue.mock.calls[0][0].body).not.toContain("**Repository:**");
  });

  it("attaches redacted debug info (whitelisted fields only) when includeDebugInfo is true", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(mockSession);
    activeSpies.push(authSpy);

    stubDb([
      // currentPath "/dashboard" has no org slug → the only select is the debug fetch
      [
        {
          type: "pr_review",
          title: "PR #12 reviewed",
          createdAt: new Date("2026-08-01T10:00:00Z"),
          message: "SECRET internal message body",
          actionUrl: "/dashboard/acme/internal-only",
        },
      ],
    ]);
    const { createIssue } = stubOctokit();

    const req = createRequest({ ...VALID_BODY, includeDebugInfo: true, currentPath: "/dashboard" });
    const res = await POST(req, {} as never);

    expect(res.status).toBe(201);
    const args = createIssue.mock.calls[0][0];

    expect(args.body).toContain("### Debug Info");
    expect(args.body).toContain('"type": "pr_review"');
    expect(args.body).toContain("PR #12 reviewed");
    // PII redaction: non-whitelisted fields must never appear
    expect(args.body).not.toContain("SECRET internal message body");
    expect(args.body).not.toContain("actionUrl");
  });

  it("submits without debug section when includeDebugInfo is false", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(mockSession);
    activeSpies.push(authSpy);

    stubDb([]);
    const { createIssue } = stubOctokit();

    const res = await POST(createRequest(VALID_BODY), {} as never);
    expect(res.status).toBe(201);
    expect(createIssue.mock.calls[0][0].body).not.toContain("Debug Info");
  });

  it("rate limits to 5 submissions per user per hour with 429 on the 6th", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(mockSession);
    activeSpies.push(authSpy);

    stubDb([]);
    stubOctokit();

    for (let i = 0; i < 5; i++) {
      const res = await POST(createRequest(VALID_BODY), {} as never);
      expect(res.status).toBe(201);
    }

    const sixth = await POST(createRequest(VALID_BODY), {} as never);
    expect(sixth.status).toBe(429);
    const data = await sixth.json();
    expect(data.error).toBeDefined();
    expect(sixth.headers.get("Retry-After")).toBeTruthy();
  });

  it("returns 502 gracefully when the GitHub API call fails", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(mockSession);
    activeSpies.push(authSpy);

    stubDb([]);
    const octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockReturnValue({
      rest: {
        issues: {
          create: mock(async () => {
            throw new Error("GitHub is down (simulated outage)");
          }),
        },
      },
    } as never);
    activeSpies.push(octokitSpy);

    const res = await POST(createRequest(VALID_BODY), {} as never);
    expect(res.status).toBe(502);
    const data = await res.json();
    expect(data.error).toContain("try again later");
  });

  it("returns 503 with a clear message when feedback destination env vars are missing", async () => {
    const authSpy = spyOn(authApi, "getSession").mockResolvedValue(mockSession);
    activeSpies.push(authSpy);

    delete process.env.FEEDBACK_REPO_FULL_NAME;
    delete process.env.FEEDBACK_INSTALLATION_ID;

    const consoleSpy = spyOn(console, "error").mockImplementation(() => {});
    activeSpies.push(consoleSpy);

    const res = await POST(createRequest(VALID_BODY), {} as never);
    expect(res.status).toBe(503);
    const data = await res.json();
    expect(data.error).toContain("configuration");
  });
});
