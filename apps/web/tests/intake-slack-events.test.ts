import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import crypto from "node:crypto";
import { NextRequest } from "next/server";
import { getTableName } from "drizzle-orm";
import { POST as handleSlackEvents } from "../src/app/api/webhooks/slack/events/route";
import { POST as handleSlackEventsAlias } from "../src/app/api/slack/events/route";
import { db, readDb } from "../src/db";
import { encrypt } from "../src/lib/encryption";

const spies: any[] = [];
const trackedSpyOn: typeof spyOn = ((obj: any, key: string) => {
  const mock = spyOn(obj, key);
  spies.push(mock);
  return mock;
}) as typeof spyOn;

describe("Task 179: Slack Events Webhook (/api/webhooks/slack/events)", () => {
  const TEST_SIGNING_SECRET = "test_slack_signing_secret_0123456789abcdef";
  const TEST_ENCRYPTION_KEY = "slack-events-test-encryption-key";
  const mockOrgId = "11111111-2222-3333-4444-555555555555";
  const mockUserId = "66666666-7777-8888-9999-000000000000";
  const mockRepoId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  const mockRecordId = "ffffffff-1111-2222-3333-444444444444";
  const mockTeamId = "T0123456789";
  const mockBotUserId = "U_BOT_DEVORBIT";
  const mockDesignatedChannel = "C_INTAKE_CHANNEL";

  const knownUser = {
    id: mockUserId,
    email: "alice@company.com",
    githubUsername: "alice-dev",
    deletedAt: null,
  };

  const mockInstallation = {
    orgId: mockOrgId,
    teamId: mockTeamId,
    botUserId: mockBotUserId,
    botTokenEncrypted: encrypt("xoxb-mock-bot-token", TEST_ENCRYPTION_KEY),
    defaultChannelId: mockDesignatedChannel,
  };

  const mockRepo = {
    id: mockRepoId,
    orgId: mockOrgId,
    fullName: "devorbyx/core",
    isActive: true,
  };

  let insertedRecords: any[] = [];
  let userFound: boolean = true;
  let userRole: string = "maintainer";
  let originalSigningSecret: string | undefined;
  let originalEncryptionKey: string | undefined;
  let originalLiteLLMProxyUrl: string | undefined;
  let originalLiteLLMMasterKey: string | undefined;
  let originalFetch: typeof global.fetch;

  function signSlackPayload(
    body: string,
    timestamp: number = Math.floor(Date.now() / 1000)
  ): {
    signature: string;
    timestamp: string;
  } {
    const base = `v0:${timestamp}:${body}`;
    const hex = crypto.createHmac("sha256", TEST_SIGNING_SECRET).update(base).digest("hex");
    return { signature: `v0=${hex}`, timestamp: String(timestamp) };
  }

  function createSignedRequest(
    url: string,
    bodyObj: Record<string, any>,
    options: { signature?: string; timestamp?: string } = {}
  ): NextRequest {
    const rawBody = JSON.stringify(bodyObj);
    const ts = options.timestamp ?? String(Math.floor(Date.now() / 1000));
    const sig = options.signature ?? signSlackPayload(rawBody, Number(ts)).signature;

    return new NextRequest(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-slack-signature": sig,
        "x-slack-request-timestamp": ts,
      },
      body: rawBody,
    });
  }

  beforeEach(() => {
    insertedRecords = [];
    userFound = true;
    userRole = "maintainer";

    originalSigningSecret = process.env.SLACK_SIGNING_SECRET;
    process.env.SLACK_SIGNING_SECRET = TEST_SIGNING_SECRET;
    originalEncryptionKey = process.env.ENCRYPTION_KEY;
    process.env.ENCRYPTION_KEY = TEST_ENCRYPTION_KEY;

    originalFetch = global.fetch;
    originalLiteLLMProxyUrl = process.env.LITELLM_PROXY_URL;
    originalLiteLLMMasterKey = process.env.LITELLM_MASTER_KEY;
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
          where: () => {
            let rows: any[] = [];
            if (tableName === "slack_installations") {
              rows = [mockInstallation];
            } else if (tableName === "users") {
              rows = userFound ? [knownUser] : [];
            } else if (tableName === "org_memberships") {
              rows = userRole === "none" ? [] : [{ role: userRole }];
            } else if (tableName === "repos") {
              rows = [mockRepo];
            }
            const p = Promise.resolve(rows);
            return Object.assign(p, {
              limit: () => Promise.resolve(rows.slice(0, 1)),
            });
          },
        };
      },
    })) as any);

    // Mock db.insert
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
    if (originalSigningSecret === undefined) delete process.env.SLACK_SIGNING_SECRET;
    else process.env.SLACK_SIGNING_SECRET = originalSigningSecret;
    if (originalEncryptionKey === undefined) delete process.env.ENCRYPTION_KEY;
    else process.env.ENCRYPTION_KEY = originalEncryptionKey;
    if (originalLiteLLMProxyUrl === undefined) delete process.env.LITELLM_PROXY_URL;
    else process.env.LITELLM_PROXY_URL = originalLiteLLMProxyUrl;
    if (originalLiteLLMMasterKey === undefined) delete process.env.LITELLM_MASTER_KEY;
    else process.env.LITELLM_MASTER_KEY = originalLiteLLMMasterKey;
    global.fetch = originalFetch;
  });

  it("URL Verification: responds with challenge token during setup handshake", async () => {
    const payload = {
      type: "url_verification",
      token: "Jhj5dZrVaK7ZwHHjRyZWjbDl",
      challenge: "3eZbrAqImPVSmqlOKJwEDnjZL7bvMbx5gwCwuUqXDi6VD3ur4Az3",
    };

    const req = createSignedRequest("http://localhost:3000/api/webhooks/slack/events", payload);
    const res = await handleSlackEvents(req);

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data).toEqual({ challenge: "3eZbrAqImPVSmqlOKJwEDnjZL7bvMbx5gwCwuUqXDi6VD3ur4Az3" });
    expect(insertedRecords.length).toBe(0);
  });

  it("Security: rejects requests with invalid or missing signatures", async () => {
    const payload = { type: "url_verification", challenge: "abc" };

    const invalidReq = createSignedRequest(
      "http://localhost:3000/api/webhooks/slack/events",
      payload,
      {
        signature: "v0=bad_signature_000000000000000000000000000000000000000000000000000000",
      }
    );

    const res = await handleSlackEvents(invalidReq);
    expect(res.status).toBe(401);
  });

  it("App Mention Event: extracts structured context and persists pending intake record", async () => {
    global.fetch = (async (url: string) => {
      const urlStr = String(url);
      if (urlStr.includes("slack.com/api/users.info")) {
        return new Response(
          JSON.stringify({
            ok: true,
            user: { profile: { email: "alice@company.com" } },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      // LiteLLM proxy call
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: "Fix memory leak in websocket connection pooling",
                  description:
                    "Reported memory leak in websocket connection pool on devorbyx/core.",
                  likely_repo: "devorbyx/core",
                  referenced_files: ["src/pool/websocket.ts"],
                  referenced_errors: ["Out of memory: Heap limit reached"],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const payload = {
      type: "event_callback",
      team_id: mockTeamId,
      event: {
        type: "app_mention",
        user: "U_ALICE_SLACK",
        text: `<@${mockBotUserId}> We have a leak in src/pool/websocket.ts on devorbyx/core: Out of memory: Heap limit reached`,
        ts: "1725638400.000100",
        channel: "C_SOME_CHANNEL",
      },
    };

    const req = createSignedRequest("http://localhost:3000/api/webhooks/slack/events", payload);
    const res = await handleSlackEvents(req);

    expect(res.status).toBe(201);
    const data = await res.json();
    expect(data.ok).toBe(true);
    expect(data.recordId).toBe(mockRecordId);
    expect(data.status).toBe("pending");
    expect(data.extractedTitle).toBe("Fix memory leak in websocket connection pooling");
    expect(data.suggestedRepoId).toBe(mockRepoId);

    // Verify DB insertion
    expect(insertedRecords.length).toBe(1);
    const record = insertedRecords[0];
    expect(record.source).toBe("slack");
    expect(record.orgId).toBe(mockOrgId);
    expect(record.userId).toBe(mockUserId);
    expect(record.sourceMessageId).toBe("1725638400.000100");
    expect(record.status).toBe("pending");
    expect(record.referencedFiles).toContain("src/pool/websocket.ts");
  });

  it("Designated Intake Channel: captures message posted in defaultChannelId without explicit mention", async () => {
    global.fetch = (async (url: string) => {
      const urlStr = String(url);
      if (urlStr.includes("slack.com/api/users.info")) {
        return new Response(
          JSON.stringify({
            ok: true,
            user: { profile: { email: "alice@company.com" } },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: "Designated channel bug report",
                  description: "Bug posted directly to intake channel.",
                  likely_repo: "devorbyx/core",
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

    const payload = {
      type: "event_callback",
      team_id: mockTeamId,
      event: {
        type: "message",
        user: "U_ALICE_SLACK",
        text: "Please check this bug report in the intake channel",
        channel: mockDesignatedChannel, // matches installation.defaultChannelId
        channel_type: "channel",
        ts: "1725638500.000200",
      },
    };

    const req = createSignedRequest("http://localhost:3000/api/webhooks/slack/events", payload);
    const res = await handleSlackEvents(req);

    expect(res.status).toBe(201);
    expect(insertedRecords.length).toBe(1);
  });

  it("Non-Intake Message: ignores messages in non-intake channels that do not mention the bot", async () => {
    const payload = {
      type: "event_callback",
      team_id: mockTeamId,
      event: {
        type: "message",
        user: "U_ALICE_SLACK",
        text: "Just general chatter in random channel",
        channel: "C_RANDOM_CHANNEL",
        channel_type: "channel",
        ts: "1725638600.000300",
      },
    };

    const req = createSignedRequest("http://localhost:3000/api/webhooks/slack/events", payload);
    const res = await handleSlackEvents(req);

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ignored).toBe(true);
    expect(data.reason).toBe("not_intake_target");
    expect(insertedRecords.length).toBe(0);
  });

  it("Bot Message Filter: ignores messages posted by bots to prevent feedback loops", async () => {
    const payload = {
      type: "event_callback",
      team_id: mockTeamId,
      event: {
        type: "message",
        subtype: "bot_message",
        bot_id: "B_SOME_BOT",
        text: "Automated alert",
        channel: mockDesignatedChannel,
        ts: "1725638700.000400",
      },
    };

    const req = createSignedRequest("http://localhost:3000/api/webhooks/slack/events", payload);
    const res = await handleSlackEvents(req);

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ignored).toBe(true);
    expect(data.reason).toBe("bot_message");
    expect(insertedRecords.length).toBe(0);
  });

  it("Unmapped Slack User: returns 200 cleanly without creating an orphan record", async () => {
    userFound = false; // DevOrbit user not found

    global.fetch = (async () => {
      return new Response(
        JSON.stringify({
          ok: true,
          user: { profile: { email: "stranger@unknown.com" } },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const payload = {
      type: "event_callback",
      team_id: mockTeamId,
      event: {
        type: "app_mention",
        user: "U_UNKNOWN_USER",
        text: `<@${mockBotUserId}> Hello`,
        channel: "C_SOME_CHANNEL",
        ts: "1725638800.000500",
      },
    };

    const req = createSignedRequest("http://localhost:3000/api/webhooks/slack/events", payload);
    const res = await handleSlackEvents(req);

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.ignored).toBe(true);
    expect(data.reason).toBe("insufficient_permissions");
    expect(insertedRecords.length).toBe(0);
  });

  it("requires the sender identity lookup even when an event includes profile metadata", async () => {
    const fetchStub = trackedSpyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ ok: false })
    );
    const response = await handleSlackEvents(
      createSignedRequest("http://localhost/api/webhooks/slack/events", {
        type: "event_callback",
        team_id: mockTeamId,
        event: {
          type: "app_mention",
          user: "U_UNMAPPED",
          user_profile: { email: knownUser.email },
          text: "Intake test",
        },
      })
    );
    expect(response.status).toBe(200);
    expect(fetchStub).toHaveBeenCalledTimes(1);
    expect(insertedRecords).toHaveLength(0);
  });

  it("Route Alias: /api/slack/events functions identically", async () => {
    const payload = {
      type: "url_verification",
      challenge: "alias_test_challenge",
    };

    const req = createSignedRequest("http://localhost:3000/api/slack/events", payload);
    const res = await handleSlackEventsAlias(req);

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.challenge).toBe("alias_test_challenge");
  });
});
