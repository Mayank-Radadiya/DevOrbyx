import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { getTableName, type Table } from "drizzle-orm";
import type { GetReceivingEmailResponseSuccess } from "resend";
import { db, intakeRecords, readDb } from "../src/db";

mock.module("server-only", () => ({}));
const { POST: handleInboundEmail } = await import("../src/app/api/webhooks/inbound-email/route");

const endpoint = "http://localhost:3000/api/webhooks/inbound-email";
const emailId = "56761188-7520-42d8-8898-ff6fc54ce618";
const orgId = "aaaaaaaa-1111-4111-8111-111111111111";
const otherOrgId = "aaaaaaaa-2222-4222-8222-222222222222";
const userId = "bbbbbbbb-2222-4222-8222-222222222222";
const repoId = "cccccccc-3333-4333-8333-333333333333";
const recordId = "dddddddd-4444-4444-8444-444444444444";
const webhookKey = Buffer.from("local-resend-signing-key");
const tokenSecret = "local-intake-token-signing-secret";
const pass = { spf: "pass", dkim: "pass", dmarc: "pass" };
const originalEnv = { ...process.env };
const originalFetch = global.fetch;

function signIntakeToken(email: string, claims: Record<string, unknown>) {
  const encoded = Buffer.from(
    JSON.stringify({
      action: "intake:create",
      orgId,
      userId,
      email,
      exp: Math.floor(Date.now() / 1000) + 300,
      ...claims,
    })
  ).toString("base64url");
  const mac = createHmac("sha256", tokenSecret).update(encoded).digest("base64url");
  return `${encoded}.${mac}`;
}

function signedRequest(data: unknown, signatureOverride?: string): NextRequest {
  const payload = JSON.stringify(data, null, 2);
  const id = "msg_local_fixture";
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", webhookKey)
    .update(`${id}.${timestamp}.${payload}`)
    .digest("base64");
  return new NextRequest(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "svix-id": id,
      "svix-timestamp": timestamp,
      "svix-signature": signatureOverride ?? `v1,${signature}`,
    },
    body: payload,
  });
}

describe("Inbound email intake", () => {
  let received: GetReceivingEmailResponseSuccess & { authentication: unknown };
  let fixtureNumber = 0;
  let sender: string;
  let token: string;
  let role: string;
  let knownUser: { id: string; email: string } | undefined;
  let existingRecord: { id: string; status: string } | undefined;
  let insertedRecords: (typeof intakeRecords.$inferInsert)[];
  let outboundRequests: string[];
  let prompts: string[];
  let providerStatus: number;
  let select: ReturnType<typeof spyOn<typeof readDb, "select">>;
  let insert: ReturnType<typeof spyOn<typeof db, "insert">>;

  function delivery(extraData: Record<string, unknown> = {}, signatureOverride?: string) {
    return signedRequest(
      {
        type: "email.received",
        created_at: "2026-12-28T00:00:00.000Z",
        data: {
          email_id: emailId,
          created_at: "2026-12-28T00:00:00.000Z",
          from: received.from,
          to: received.to,
          cc: [],
          bcc: [],
          received_for: [],
          message_id: "<mail@example.com>",
          subject: received.subject,
          attachments: [],
          ...extraData,
        },
      },
      signatureOverride
    );
  }

  function intakeToken(claims: Record<string, unknown> = {}) {
    return signIntakeToken(sender, claims);
  }

  function subjectWithToken(value: string) {
    return `[devorbit-intake:${value}] Bug in UserAuthService`;
  }

  beforeEach(() => {
    process.env.RESEND_API_KEY = "re_local_fixture";
    process.env.RESEND_WEBHOOK_SECRET = `whsec_${webhookKey.toString("base64")}`;
    process.env.INBOUND_EMAIL_TOKEN_SECRET = tokenSecret;
    process.env.INBOUND_EMAIL_INTAKE_ENABLED = "true";
    process.env.LITELLM_PROXY_URL = "http://localhost:4000";
    process.env.LITELLM_MASTER_KEY = "test_key";
    delete process.env.RESEND_BASE_URL;

    sender = `contributor-${++fixtureNumber}@company.com`;
    token = intakeToken();
    received = {
      object: "email",
      id: emailId,
      from: sender,
      to: ["intake+acme-corp@devorbit.io"],
      created_at: "2026-12-28T00:00:00.000Z",
      subject: subjectWithToken(token),
      text: "Encountered NullPointerException: token cannot be null in src/services/UserAuthService.ts",
      html: null,
      message_id: "<mail@example.com>",
      cc: [],
      bcc: [],
      reply_to: [],
      received_for: [],
      headers: {},
      attachments: [],
      authentication: pass,
    };
    role = "contributor";
    knownUser = { id: userId, email: sender };
    existingRecord = undefined;
    insertedRecords = [];
    outboundRequests = [];
    prompts = [];
    providerStatus = 200;

    global.fetch = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
      const url = String(input);
      outboundRequests.push(url);
      if (url === `https://api.resend.com/emails/receiving/${emailId}?html_format=cid`) {
        expect(new Headers(init?.headers).get("authorization")).toBe("Bearer re_local_fixture");
        return providerStatus === 200
          ? Response.json(received)
          : Response.json(
              { name: "application_error", statusCode: providerStatus, message: "Unavailable" },
              { status: providerStatus }
            );
      }
      if (url === "http://localhost:4000/v1/chat/completions") {
        prompts.push(String(init?.body));
        return Response.json({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: "Fix NullPointerException in UserAuthService",
                  description: "Authentication fails in token validation",
                  likely_repo: "acme/backend-api",
                  referenced_files: ["src/services/UserAuthService.ts"],
                  referenced_errors: ["NullPointerException: token cannot be null"],
                }),
              },
            },
          ],
        });
      }
      throw new Error(`Unexpected outbound request to ${url}`);
    }) as typeof fetch;

    select = spyOn(readDb, "select").mockImplementation((() => ({
      from: (table: Table) => ({
        innerJoin: () => ({
          where: async () => [
            { orgId, role, orgSlug: "acme-corp" },
            { orgId: otherOrgId, role, orgSlug: "other-org" },
          ],
        }),
        where: () => {
          const byTable = {
            users: knownUser ? [knownUser] : [],
            repos: [{ id: repoId, fullName: "acme/backend-api" }],
            intake_records: existingRecord ? [existingRecord] : [],
          };
          const rows = byTable[getTableName(table) as keyof typeof byTable] ?? [];
          return Object.assign(Promise.resolve(rows), { limit: async () => rows.slice(0, 1) });
        },
      }),
    })) as unknown as typeof readDb.select);

    insert = spyOn(db, "insert").mockImplementation((() => ({
      values: (record: typeof intakeRecords.$inferInsert) => {
        insertedRecords.push(record);
        return { returning: async () => [{ id: recordId, ...record }] };
      },
    })) as unknown as typeof db.insert);
  });

  afterEach(() => {
    select.mockRestore();
    insert.mockRestore();
    global.fetch = originalFetch;
    process.env = { ...originalEnv };
  });

  function expectNoIntake() {
    expect(insertedRecords).toHaveLength(0);
    expect(prompts).toHaveLength(0);
  }

  for (const flag of [undefined, "false", "", "TRUE", " true"]) {
    it(`disables intake before reading a signed delivery when the feature flag is ${JSON.stringify(flag)}`, async () => {
      if (flag === undefined) delete process.env.INBOUND_EMAIL_INTAKE_ENABLED;
      else process.env.INBOUND_EMAIL_INTAKE_ENABLED = flag;

      const request = delivery();
      const response = await handleInboundEmail(request);
      expect(response.status).toBe(503);
      expect(request.bodyUsed).toBe(false);
      expect(outboundRequests).toHaveLength(0);
      expect(select).not.toHaveBeenCalled();
      expectNoIntake();
    });
  }

  it("rejects an invalid signature even when the email and token would authorize intake", async () => {
    const response = await handleInboundEmail(delivery({}, "v1,invalid"));
    expect(response.status).toBe(401);
    expect(outboundRequests).toHaveLength(0);
    expect(select).not.toHaveBeenCalled();
    expectNoIntake();
  });

  it("rejects a missing signature before looking up the message", async () => {
    const request = delivery();
    request.headers.delete("svix-signature");
    const response = await handleInboundEmail(request);
    expect(response.status).toBe(401);
    expect(outboundRequests).toHaveLength(0);
    expect(select).not.toHaveBeenCalled();
    expectNoIntake();
  });

  it("rejects a malformed raw body whose signature was computed over different bytes", async () => {
    const verifiedRequest = delivery();
    const request = new NextRequest(endpoint, {
      method: "POST",
      headers: verifiedRequest.headers,
      body: "{",
    });
    const response = await handleInboundEmail(request);
    expect(response.status).toBe(401);
    expect(outboundRequests).toHaveLength(0);
    expectNoIntake();
  });

  it("rejects delivery when the webhook signing secret is unset", async () => {
    delete process.env.RESEND_WEBHOOK_SECRET;
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(401);
    expect(outboundRequests).toHaveLength(0);
    expect(select).not.toHaveBeenCalled();
    expectNoIntake();
  });

  for (const method of ["spf", "dkim", "dmarc"] as const) {
    it(`rejects missing provider ${method.toUpperCase()} even when the other methods pass`, async () => {
      const authentication: Partial<typeof pass> = { ...pass };
      delete authentication[method];
      received.authentication = authentication;
      const response = await handleInboundEmail(delivery());
      expect(response.status).toBe(403);
      expect(select).not.toHaveBeenCalled();
      expectNoIntake();
    });

    it(`rejects failing provider ${method.toUpperCase()} even when the other methods pass`, async () => {
      received.authentication = { ...pass, [method]: "fail" };
      const response = await handleInboundEmail(delivery());
      expect(response.status).toBe(403);
      expect(select).not.toHaveBeenCalled();
      expectNoIntake();
    });
  }

  it("rejects a forged Authentication-Results header without provider verdicts", async () => {
    received.authentication = null;
    received.headers = {
      "authentication-results": "mx.example.com; spf=pass; dkim=pass; dmarc=pass",
    };
    const response = await handleInboundEmail(delivery({ authentication: pass }));
    expect(response.status).toBe(403);
    expect(select).not.toHaveBeenCalled();
    expectNoIntake();
  });

  it("ignores signed events for other webhook types", async () => {
    const response = await handleInboundEmail(signedRequest({ type: "email.delivered" }));
    expect(await response.json()).toEqual({ status: "ignored" });
    expect(outboundRequests).toHaveLength(0);
    expectNoIntake();
  });

  it("rejects an email event without a Resend email ID", async () => {
    const response = await handleInboundEmail(delivery({ email_id: undefined }));
    expect(response.status).toBe(400);
    expect(outboundRequests).toHaveLength(0);
    expectNoIntake();
  });

  it("rejects empty or invalid sender addresses", async () => {
    received.from = "invalid sender";
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(400);
    expectNoIntake();
  });

  it("rejects an email whose API response does not match the verified event ID", async () => {
    received.id = "8482b14b-cc59-457c-87c3-92bda8c6566e";
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(400);
    expectNoIntake();
  });

  it("fails closed when Resend cannot retrieve the verified email", async () => {
    providerStatus = 503;
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(502);
    expect(select).not.toHaveBeenCalled();
    expectNoIntake();
  });

  it("rejects a known From address without a signed token", async () => {
    received.subject = "Bug in UserAuthService";
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(403);
    expect(select).not.toHaveBeenCalled();
    expectNoIntake();
  });

  it("rejects an expired intake token", async () => {
    received.subject = subjectWithToken(intakeToken({ exp: Math.floor(Date.now() / 1000) - 10 }));
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(403);
    expectNoIntake();
  });

  it("rejects a token for another organization even if the sender can contribute to both", async () => {
    received.subject = subjectWithToken(intakeToken({ orgId: otherOrgId }));
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(403);
    expectNoIntake();
  });

  it("rejects a token for an organization where the sender is not a member", async () => {
    received.to = ["intake@devorbit.io"];
    received.subject = subjectWithToken(intakeToken({ orgId: repoId }));
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(403);
    expectNoIntake();
  });

  it("rejects a recipient tag outside the token's organization", async () => {
    received.to = ["intake+another-org@devorbit.io"];
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(403);
    expectNoIntake();
  });

  it("rejects a tampered intake token", async () => {
    const [claims, mac] = token.split(".");
    const tamperedMac = (mac.startsWith("A") ? "B" : "A") + mac.slice(1);
    received.subject = subjectWithToken(`${claims}.${tamperedMac}`);
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(403);
    expectNoIntake();
  });

  it("rejects a token bound to another sender email", async () => {
    received.subject = subjectWithToken(intakeToken({ email: "another@company.com" }));
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(403);
    expectNoIntake();
  });

  it("rejects a token bound to another user ID", async () => {
    received.subject = subjectWithToken(intakeToken({ userId: otherOrgId }));
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(403);
    expectNoIntake();
  });

  it("rejects a token signed for another action", async () => {
    received.subject = subjectWithToken(intakeToken({ action: "intake:confirm" }));
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(403);
    expectNoIntake();
  });

  it("rejects a valid token when the token signing secret is unset", async () => {
    delete process.env.INBOUND_EMAIL_TOKEN_SECRET;
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(403);
    expectNoIntake();
  });

  it("extracts context and creates only a pending intake when all checks pass", async () => {
    received.subject = `Re: ${subjectWithToken(token)}`;
    received.text = `${received.text}\nQuoted subject: ${received.subject}`;
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      success: true,
      recordId,
      status: "pending",
      extractedTitle: "Fix NullPointerException in UserAuthService",
      suggestedRepoId: repoId,
    });
    expect(insertedRecords).toHaveLength(1);
    expect(insertedRecords[0]).toMatchObject({
      orgId,
      userId,
      source: "email",
      sourceMessageId: emailId,
      status: "pending",
      referencedFiles: ["src/services/UserAuthService.ts"],
      referencedErrors: ["NullPointerException: token cannot be null"],
    });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain("Encountered NullPointerException");
    expect(prompts[0]).not.toContain(token);
    expect(JSON.stringify(insertedRecords[0])).not.toContain(token);
  });

  it("uses the token organization for an untagged recipient", async () => {
    received.to = ["intake@devorbit.io"];
    received.subject = subjectWithToken(intakeToken({ orgId: otherOrgId }));
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(201);
    expect(insertedRecords[0].orgId).toBe(otherOrgId);
  });

  it("ignores an email with a token for a sender who is no longer mapped", async () => {
    knownUser = undefined;
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "ignored", reason: "unmapped_sender" });
    expectNoIntake();
  });

  it("ignores an email with a valid token when the sender lacks contributor access", async () => {
    role = "viewer";
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      status: "ignored",
      reason: "insufficient_permissions",
    });
    expectNoIntake();
  });

  it("does not insert a second intake on repeat delivery", async () => {
    existingRecord = { id: recordId, status: "pending" };
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ status: "duplicate", recordId });
    expectNoIntake();
  });

  it("rate limits a verified sender after 20 deliveries in a minute", async () => {
    const floodSender = "flood-probe@company.com";
    received.from = floodSender;
    received.subject = subjectWithToken(intakeToken({ email: floodSender }));
    knownUser = { id: userId, email: floodSender };
    for (let i = 0; i < 20; i++) {
      const response = await handleInboundEmail(delivery());
      expect(response.status).toBe(201);
    }
    const response = await handleInboundEmail(delivery());
    expect(response.status).toBe(429);
    expect(insertedRecords).toHaveLength(20);
  });
});
