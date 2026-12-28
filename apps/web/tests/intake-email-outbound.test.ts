import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { randomUUID } from "node:crypto";
import { getTableName, type Table } from "drizzle-orm";
import { NextRequest } from "next/server";
import { db, type OrgRole } from "../src/db";
import { auth } from "../src/lib/auth";
import type { AuthSessionData } from "../src/lib/auth-utils";

mock.module("server-only", () => ({}));
const { POST } = await import("../src/app/api/orgs/[orgId]/intake/email/route");
const { verifyIntakeEmailToken } = await import("../src/lib/intake/email-token");

const orgId = "aaaaaaaa-1111-4111-8111-111111111111";
const endpoint = `http://localhost:3000/api/orgs/${orgId}/intake/email`;
const email = "contributor@example.com";
const originalEnv = { ...process.env };
const originalFetch = global.fetch;

describe("Outbound intake email", () => {
  let session: AuthSessionData;
  let userId: string;
  let role: OrgRole | null;
  let orgSlug: string | null;
  let requests: Array<{ url: string; authorization: string | null; body: { subject: string } }>;
  let providerResponse: (subject: string) => Response;
  let consoleOutput: unknown[][];

  function send(body = JSON.stringify({ subject: "Review this incident" })) {
    return POST(
      new NextRequest(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      }),
      { params: Promise.resolve({ orgId }) }
    );
  }

  beforeEach(() => {
    process.env.INBOUND_EMAIL_INTAKE_ENABLED = "true";
    process.env.INBOUND_EMAIL_TOKEN_SECRET = "local-test-secret";
    process.env.RESEND_API_KEY = "re_local_fixture";
    process.env.INBOUND_EMAIL_FROM = "notifications@example.com";
    process.env.INBOUND_EMAIL_REPLY_TO_DOMAIN = "inbound.example.com";
    process.env.DISABLE_REDIS_RATE_LIMIT = "true";
    delete process.env.RESEND_BASE_URL;

    const now = new Date();
    userId = randomUUID();
    session = {
      user: {
        id: userId,
        email,
        emailVerified: true,
        name: "Contributor",
        image: null,
        githubId: "1",
        isSuperAdmin: false,
        createdAt: now,
        updatedAt: now,
      },
      session: {
        id: userId,
        userId,
        token: "mock-session",
        expiresAt: new Date(now.getTime() + 60_000),
        createdAt: now,
        updatedAt: now,
      },
    };
    role = "contributor";
    orgSlug = "acme-corp";
    requests = [];
    providerResponse = () => Response.json({ id: "76bb4c82-52b2-4a21-ae94-f9fec35a0910" });
    consoleOutput = [];

    spyOn(auth.api, "getSession").mockResolvedValue(session);
    spyOn(db, "select").mockImplementation((() => ({
      from: (table: Table) => ({
        where: () => ({
          limit: async () => {
            switch (getTableName(table)) {
              case "org_memberships":
                return role ? [{ orgId, role }] : [];
              case "orgs":
                return orgSlug ? [{ slug: orgSlug }] : [];
              default:
                throw new Error("Unexpected table in email intake");
            }
          },
        }),
      }),
    })) as unknown as typeof db.select);

    global.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = String(input);
      const body = JSON.parse(String(init?.body));
      requests.push({ url, authorization: new Headers(init?.headers).get("authorization"), body });
      return providerResponse(body.subject);
    }) as typeof fetch;

    for (const method of ["debug", "info", "log", "warn", "error"] as const) {
      spyOn(console, method).mockImplementation((...args: unknown[]) => {
        consoleOutput.push(args);
      });
    }
  });

  afterEach(() => {
    mock.restore();
    process.env = { ...originalEnv };
    global.fetch = originalFetch;
  });

  it("requires authentication before checking the feature gate", async () => {
    spyOn(auth.api, "getSession").mockResolvedValue(null);
    delete process.env.INBOUND_EMAIL_INTAKE_ENABLED;
    expect((await send()).status).toBe(401);
    expect(requests).toHaveLength(0);
  });

  it("blocks viewers and actors without an active membership", async () => {
    for (const deniedRole of ["viewer", null] as const) {
      role = deniedRole;
      expect((await send()).status).toBe(403);
    }
    expect(requests).toHaveLength(0);
  });

  it("blocks an authenticated actor whose email is unverified", async () => {
    session.user.emailVerified = false;
    expect((await send()).status).toBe(403);
    expect(requests).toHaveLength(0);
  });

  for (const flag of [undefined, "false", "", "TRUE", " true"]) {
    it(`blocks outbound email if the flag is ${JSON.stringify(flag)}`, async () => {
      if (flag === undefined) delete process.env.INBOUND_EMAIL_INTAKE_ENABLED;
      else process.env.INBOUND_EMAIL_INTAKE_ENABLED = flag;
      expect((await send()).status).toBe(503);
      expect(requests).toHaveLength(0);
    });
  }

  for (const name of [
    "INBOUND_EMAIL_TOKEN_SECRET",
    "RESEND_API_KEY",
    "INBOUND_EMAIL_FROM",
    "INBOUND_EMAIL_REPLY_TO_DOMAIN",
  ]) {
    it(`fails closed when ${name} is missing or blank`, async () => {
      delete process.env[name];
      expect((await send()).status).toBe(503);
      process.env[name] = "  ";
      expect((await send()).status).toBe(503);
      expect(requests).toHaveLength(0);
    });
  }

  it("rejects malformed JSON, an empty subject and subject header injection", async () => {
    for (const body of [
      "{",
      "{}",
      '{"subject":"   "}',
      JSON.stringify({ subject: "Review\r\nBcc: bad@example.com" }),
    ]) {
      expect((await send(body)).status).toBe(400);
    }
    expect(requests).toHaveLength(0);
  });

  it("rejects injected From, reply domain, actor address and unsafe organization slug", async () => {
    process.env.INBOUND_EMAIL_FROM = "notifications@example.com\n";
    expect((await send()).status).toBe(503);
    process.env.INBOUND_EMAIL_FROM = "notifications@example.com";
    process.env.INBOUND_EMAIL_REPLY_TO_DOMAIN = "example.com\r\nBcc: third@example.com";
    expect((await send()).status).toBe(503);
    process.env.INBOUND_EMAIL_REPLY_TO_DOMAIN = "inbound.example.com";
    orgSlug = "injected@example.com";
    expect((await send()).status).toBe(503);
    orgSlug = "acme-corp";
    session.user.email = "contributor@example.com\n";
    expect((await send()).status).toBe(503);
    expect(requests).toHaveLength(0);
  });

  it("sends a valid token only to the verified actor with the active org's reply address", async () => {
    const now = 1_800_000_000;
    spyOn(Date, "now").mockReturnValue(now * 1000);
    const response = await send(
      JSON.stringify({
        subject: "Review this incident",
        email: "attacker@example.com",
        userId: orgId,
        orgId: userId,
      })
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ sent: true });
    expect(requests).toHaveLength(1);
    const [request] = requests;
    expect(request).toMatchObject({
      url: "https://api.resend.com/emails",
      authorization: "Bearer re_local_fixture",
      body: {
        from: "notifications@example.com",
        to: [email],
        reply_to: "intake+acme-corp@inbound.example.com",
      },
    });
    const authorization = verifyIntakeEmailToken(`Re: ${request.body.subject}`);
    expect(authorization).toMatchObject({
      action: "intake:create",
      orgId,
      userId,
      email,
      exp: now + 300,
      subject: "Review this incident",
    });
    expect(
      JSON.stringify(consoleOutput).includes(authorization?.token ?? request.body.subject)
    ).toBe(false);
  });

  it("reports provider rejection without echoing or logging its token-bearing error", async () => {
    providerResponse = (subject) =>
      Response.json({ name: "validation_error", message: subject }, { status: 422 });
    const response = await send();
    expect(response.status).toBe(502);
    const [request] = requests;
    const authorization = verifyIntakeEmailToken(request.body.subject);
    expect(authorization).not.toBeNull();
    const token = authorization?.token ?? request.body.subject;
    expect((await response.text()).includes(token)).toBe(false);
    expect(JSON.stringify(consoleOutput).includes(token)).toBe(false);
  });

  it("requires a provider acceptance ID", async () => {
    providerResponse = () => Response.json({});
    expect((await send()).status).toBe(502);
    expect(requests).toHaveLength(1);
  });

  it("enforces the outbound rate limit before sending a sixth email", async () => {
    spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    for (let i = 0; i < 5; i++) {
      expect((await send()).status).toBe(200);
    }
    const response = await send();
    expect(response.status).toBe(429);
    expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(requests).toHaveLength(5);
  });
});
