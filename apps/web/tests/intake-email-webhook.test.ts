import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { createHmac } from "node:crypto";
import { NextRequest } from "next/server";
import { getTableName } from "drizzle-orm";
import { POST as handleInboundEmail } from "../src/app/api/webhooks/inbound-email/route";
import { db, readDb } from "../src/db";

const spies: any[] = [];
const trackedSpyOn: typeof spyOn = ((obj: any, key: string) => {
  const mock = spyOn(obj, key);
  spies.push(mock);
  return mock;
}) as typeof spyOn;

describe("Task 179: Inbound Email Webhook (/api/webhooks/inbound-email)", () => {
  const mockOrgId = "aaaaaaaa-1111-1111-1111-111111111111";
  const mockUserId = "bbbbbbbb-2222-2222-2222-222222222222";
  const mockRepoId = "cccccccc-3333-3333-3333-333333333333";
  const mockRecordId = "dddddddd-4444-4444-4444-444444444444";

  const knownUser = {
    id: mockUserId,
    email: "contributor@company.com",
    githubUsername: "contributor-dev",
    deletedAt: null,
  };

  const membershipRow = {
    orgId: mockOrgId,
    userId: mockUserId,
    role: "contributor",
    orgName: "Acme Corp",
    orgSlug: "acme-corp",
  };

  const mockRepo = {
    id: mockRepoId,
    orgId: mockOrgId,
    fullName: "acme/backend-api",
    isActive: true,
  };

  const originalEnv = { ...process.env };
  const testSigningKey = Buffer.from("local-resend-signing-key");

  function signedRequest(data: unknown): NextRequest {
    const payload = JSON.stringify(data);
    const id = "msg_local_fixture";
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = createHmac("sha256", testSigningKey)
      .update(`${id}.${timestamp}.${payload}`)
      .digest("base64");
    return new NextRequest("http://localhost:3000/api/webhooks/inbound-email", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "svix-id": id,
        "svix-timestamp": timestamp,
        "svix-signature": `v1,${signature}`,
      },
      body: payload,
    });
  }

  let insertedRecords: any[] = [];
  let userFound: boolean = true;
  let userRole: string = "contributor";
  let activeRepoFound: boolean = true;
  let originalFetch: typeof global.fetch;

  beforeEach(() => {
    insertedRecords = [];
    userFound = true;
    userRole = "contributor";
    activeRepoFound = true;

    originalFetch = global.fetch;
    global.fetch = (async () => {
      throw new Error("Unexpected outbound fetch in webhook test");
    }) as unknown as typeof fetch;
    process.env.RESEND_API_KEY = "re_local_fixture";
    process.env.RESEND_WEBHOOK_SECRET = `whsec_${testSigningKey.toString("base64")}`;
    process.env.LITELLM_PROXY_URL = "http://localhost:4000";
    process.env.LITELLM_MASTER_KEY = "test_key";

    // Table-aware mock for readDb.select
    trackedSpyOn(readDb, "select").mockImplementation((() => ({
      from: (table: any) => {
        let tableName = "";
        try {
          tableName = getTableName(table);
        } catch {
          tableName = "";
        }

        return {
          innerJoin: () => ({
            where: () => {
              if (userRole === "none") return Promise.resolve([]);
              return Promise.resolve([{ ...membershipRow, role: userRole }]);
            },
          }),
          where: () => {
            const rows =
              tableName === "users"
                ? userFound
                  ? [knownUser]
                  : []
                : tableName === "repos"
                  ? activeRepoFound
                    ? [mockRepo]
                    : []
                  : [];
            const p = Promise.resolve(rows);
            return Object.assign(p, {
              limit: () => Promise.resolve(rows.slice(0, 1)),
            });
          },
        };
      },
    })) as any);

    // Mock db.insert for intake_records
    trackedSpyOn(db, "insert").mockImplementation((() => ({
      values: (val: any) => {
        const row = {
          id: mockRecordId,
          ...val,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        insertedRecords.push(row);
        return {
          returning: () => Promise.resolve([row]),
        };
      },
    })) as any);
  });

  afterEach(() => {
    for (const mock of spies) mock.mockRestore();
    spies.length = 0;
    global.fetch = originalFetch;
    process.env = { ...originalEnv };
  });

  it("rejects an invalid signature before parsing the payload", async () => {
    const response = await handleInboundEmail(
      new NextRequest("http://localhost:3000/api/webhooks/inbound-email", {
        method: "POST",
        headers: {
          "svix-id": "msg_local_test",
          "svix-timestamp": String(Math.floor(Date.now() / 1000)),
          "svix-signature": "v1,invalid",
        },
        body: "{",
      })
    );
    expect(response.status).toBe(401);
    expect(readDb.select).not.toHaveBeenCalled();
  });

  it("rejects an unsigned request before sender lookup", async () => {
    const response = await handleInboundEmail(
      new NextRequest("http://localhost:3000/api/webhooks/inbound-email", { method: "POST" })
    );
    expect(response.status).toBe(401);
    expect(readDb.select).not.toHaveBeenCalled();
  });

  it("rejects delivery when the signing secret is unset", async () => {
    delete process.env.RESEND_WEBHOOK_SECRET;
    const response = await handleInboundEmail(signedRequest({ type: "email.received" }));
    expect(response.status).toBe(401);
    expect(readDb.select).not.toHaveBeenCalled();
  });

  it("ignores a recipient tag outside the sender's organizations", async () => {
    const response = await handleInboundEmail(
      signedRequest({
        type: "email.received",
        data: { from: knownUser.email, to: ["intake+another-org@devorbit.io"] },
      })
    );
    expect(await response.json()).toEqual({
      status: "ignored",
      reason: "insufficient_permissions",
    });
    expect(insertedRecords).toHaveLength(0);
  });

  it("The Inbound Email Intake Test: maps sender, extracts context via LLM, and creates pending intake record", async () => {
    global.fetch = (async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: "Fix NullPointerException in UserAuthService",
                  description:
                    "Authentication fails on staging due to null pointer in token validation.",
                  likely_repo: "acme/backend-api",
                  referenced_files: ["src/services/UserAuthService.ts"],
                  referenced_errors: ["NullPointerException: token cannot be null"],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const emailPayload = {
      type: "email.received",
      data: {
        email_id: "msg_email_12345",
        from: "Jane Contributor <contributor@company.com>",
        to: ["intake@devorbit.io"],
        subject: "Bug in UserAuthService",
        text: "Encountered NullPointerException: token cannot be null in src/services/UserAuthService.ts on acme/backend-api",
      },
    };

    const req = signedRequest(emailPayload);

    const res = await handleInboundEmail(req);
    expect(res.status).toBe(201);

    const body = await res.json();
    expect(body.success).toBe(true);
    expect(body.recordId).toBe(mockRecordId);
    expect(body.status).toBe("pending");
    expect(body.extractedTitle).toBe("Fix NullPointerException in UserAuthService");
    expect(body.suggestedRepoId).toBe(mockRepoId);

    // Verify record in database
    expect(insertedRecords.length).toBe(1);
    const saved = insertedRecords[0];
    expect(saved.orgId).toBe(mockOrgId);
    expect(saved.userId).toBe(mockUserId);
    expect(saved.source).toBe("email");
    expect(saved.sourceMessageId).toBe("msg_email_12345");
    expect(saved.status).toBe("pending");
    expect(saved.referencedFiles).toContain("src/services/UserAuthService.ts");
    expect(saved.referencedErrors[0]).toContain("NullPointerException");
  });

  it("The Unmapped Sender Test: unknown sender returns 200 cleanly without creating an orphan record", async () => {
    userFound = false; // sender is not in users table

    const emailPayload = {
      type: "email.received",
      data: {
        from: "stranger@unknown-domain.com",
        to: ["intake@devorbit.io"],
        subject: "Unknown submission",
        text: "Please help fix this bug",
      },
    };

    const req = signedRequest(emailPayload);

    const res = await handleInboundEmail(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.status).toBe("ignored");
    expect(body.reason).toBe("unmapped_sender");

    // Must NOT create an orphan record
    expect(insertedRecords.length).toBe(0);
  });

  it("Insufficient Permissions Test: viewer role returns 200 cleanly without creating an orphan record", async () => {
    userRole = "viewer"; // lacks contributor permissions

    const emailPayload = {
      from: "contributor@company.com",
      subject: "Viewer attempt",
      text: "Viewing user trying to create intake",
    };

    const req = signedRequest(emailPayload);

    const res = await handleInboundEmail(req);
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.status).toBe("ignored");
    expect(body.reason).toBe("insufficient_permissions");

    expect(insertedRecords.length).toBe(0);
  });

  it("Strict Boundary: stops short of creating any GitHub issues or branches", async () => {
    global.fetch = (async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: "A simple intake title",
                  description: "A simple description",
                  likely_repo: "acme/backend-api",
                  referenced_files: [],
                  referenced_errors: [],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const emailPayload = {
      from: "contributor@company.com",
      subject: "Test Boundary",
      text: "Just checking",
    };

    const req = signedRequest(emailPayload);

    const res = await handleInboundEmail(req);
    expect(res.status).toBe(201);

    // Confirm that the status is strictly 'pending' and only an intake_record is created
    expect(insertedRecords.length).toBe(1);
    expect(insertedRecords[0].status).toBe("pending");
  });

  it("Malformed Payload: returns 400 for empty or invalid sender", async () => {
    const req = signedRequest({ text: "Missing sender" });

    const res = await handleInboundEmail(req);
    expect(res.status).toBe(400);
    expect(insertedRecords.length).toBe(0);
  });

  it("Duplicate Delivery: same source message id returns 200 duplicate without second insert", async () => {
    global.fetch = (async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: "Retry storm",
                  description: "same message delivered twice",
                  likely_repo: "acme/backend-api",
                  referenced_files: [],
                  referenced_errors: [],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )) as unknown as typeof fetch;

    // Overlay: intake_records lookup finds the already-stored message,
    // all other tables behave like the base mock above.
    const dupSpy = trackedSpyOn(readDb, "select").mockImplementation(((_fields: any) => ({
      from: (table: any) => {
        let tableName = "";
        try {
          tableName = getTableName(table);
        } catch {
          tableName = "";
        }
        if (tableName === "intake_records") {
          return {
            where: () => ({
              limit: () => Promise.resolve([{ id: mockRecordId, status: "pending" }]),
            }),
          };
        }
        return {
          innerJoin: () => ({
            where: () => Promise.resolve([{ ...membershipRow, role: userRole }]),
          }),
          where: () => {
            const rows =
              tableName === "users" ? [knownUser] : tableName === "repos" ? [mockRepo] : [];
            const p = Promise.resolve(rows);
            return Object.assign(p, { limit: () => Promise.resolve(rows.slice(0, 1)) });
          },
        };
      },
    })) as any);

    const emailPayload = {
      from: "dedup-probe@company.com",
      to: ["intake@devorbit.io"],
      subject: "Retry storm",
      text: "same message delivered twice",
      email_id: "msg_dup_999",
    };
    const makeReq = () => signedRequest(emailPayload);

    const res = await handleInboundEmail(makeReq());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.status).toBe("duplicate");
    expect(body.recordId).toBe(mockRecordId);
    expect(insertedRecords.length).toBe(0);
    dupSpy.mockRestore();
  });

  it("Flood Guard: sender exceeding per-minute cap gets 429", async () => {
    global.fetch = (async () =>
      new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: "bulk send",
                  description: "bulk send",
                  likely_repo: "acme/backend-api",
                  referenced_files: [],
                  referenced_errors: [],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )) as unknown as typeof fetch;

    let lastStatus = 0;
    for (let i = 0; i < 21; i++) {
      const req = signedRequest({
        from: "flood-probe@company.com",
        to: ["intake@devorbit.io"],
        subject: `Flood ${i}`,
        text: "bulk send",
      });
      const res = await handleInboundEmail(req);
      lastStatus = res.status;
      await res.json();
    }
    expect(lastStatus).toBe(429);
  });
});
