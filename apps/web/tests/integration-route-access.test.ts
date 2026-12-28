import { expect, it, spyOn } from "bun:test";
import { NextRequest } from "next/server";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import * as internalAuth from "@/lib/internal-auth";
import { POST as dispatch } from "@/app/api/internal/slack/dispatch/route";
import { POST as discord } from "@/app/api/discord/interactions/route";
import { GET as channels, POST as setChannel } from "@/app/api/orgs/[orgId]/slack/channels/route";
import { POST as disconnect } from "@/app/api/orgs/[orgId]/slack/disconnect/route";
import { GET as start } from "@/app/api/slack/oauth/start/route";
import { POST as interactions } from "@/app/api/webhooks/slack/interactions/route";
import { handleDiscordInteraction, signTestInteraction } from "@/lib/discord/interactions";

const userId = "a1111111-1111-1111-1111-111111111111";
const orgId = "b2222222-2222-2222-2222-222222222222";
const otherOrgId = "c3333333-3333-3333-3333-333333333333";
const sessionApi = auth.api as unknown as { getSession: () => Promise<unknown> };
const database = db as unknown as { select: () => unknown };

it.each([
  ["GET", "channels", channels],
  ["POST", "channels", setChannel],
  ["POST", "disconnect", disconnect],
  ["GET", "oauth/start", start],
] as const)("%s %s denies guests and owners of a different org", async (method, path, handler) => {
  const url =
    path === "oauth/start"
      ? `http://localhost/api/slack/oauth/start?orgId=${orgId}`
      : `http://localhost/api/orgs/${orgId}/slack/${path}`;
  const session = spyOn(sessionApi, "getSession").mockResolvedValue(null);
  const select = spyOn(database, "select").mockImplementation(() => ({
    from: () => ({
      where: () => ({ limit: async () => [{ orgId: otherOrgId, role: "owner" }] }),
    }),
  }));
  try {
    const invoke = () => handler(new NextRequest(url, { method }), { params: { orgId } });
    expect((await invoke()).status).toBe(401);
    expect(select).not.toHaveBeenCalled();
    session.mockResolvedValue({ user: { id: userId }, session: { userId } });
    expect((await invoke()).status).toBe(403);
    expect(select).toHaveBeenCalledTimes(1);
  } finally {
    session.mockRestore();
    select.mockRestore();
  }
});

it("requires a configured worker secret and rejects an incorrect secret", async () => {
  const saved = process.env.INTERNAL_API_SECRET;
  const verify = spyOn(internalAuth, "verifyInternalApiSecret").mockReturnValue(true);
  const request = () =>
    new NextRequest("http://localhost/api/internal/slack/dispatch", {
      method: "POST",
      headers: { "x-internal-secret": "test-incorrect-secret" },
      body: "{}",
    });
  try {
    delete process.env.INTERNAL_API_SECRET;
    expect((await dispatch(request())).status).toBe(401);
    expect(verify).not.toHaveBeenCalled();
    verify.mockRestore();
    process.env.INTERNAL_API_SECRET = "test-configured-secret";
    expect((await dispatch(request())).status).toBe(401);
  } finally {
    verify.mockRestore();
    if (saved === undefined) delete process.env.INTERNAL_API_SECRET;
    else process.env.INTERNAL_API_SECRET = saved;
  }
});

it("returns only a pong for a verified Discord handshake and rejects a bad signature", async () => {
  const saved = process.env.DISCORD_PUBLIC_KEY;
  const timestamp = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({ type: 1 });
  const { publicKeyHex, signatureHex } = signTestInteraction(timestamp, body);
  process.env.DISCORD_PUBLIC_KEY = publicKeyHex;
  const request = (signature: string) =>
    new NextRequest("http://localhost/api/discord/interactions", {
      method: "POST",
      headers: { "x-signature-timestamp": timestamp, "x-signature-ed25519": signature },
      body,
    });
  try {
    const response = await discord(request(signatureHex));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ type: 1 });
    expect((await discord(request("invalid"))).status).toBe(401);
  } finally {
    if (saved === undefined) delete process.env.DISCORD_PUBLIC_KEY;
    else process.env.DISCORD_PUBLIC_KEY = saved;
  }
});

it("rejects a bad signature on the Slack interactions alias", async () => {
  const saved = process.env.SLACK_SIGNING_SECRET;
  process.env.SLACK_SIGNING_SECRET = "test-slack-signature-secret";
  try {
    const response = await interactions(
      new NextRequest("http://localhost/api/webhooks/slack/interactions", {
        method: "POST",
        headers: {
          "x-slack-signature": "v0=invalid",
          "x-slack-request-timestamp": String(Math.floor(Date.now() / 1000)),
        },
        body: "payload={}",
      })
    );
    expect(response.status).toBe(401);
  } finally {
    if (saved === undefined) delete process.env.SLACK_SIGNING_SECRET;
    else process.env.SLACK_SIGNING_SECRET = saved;
  }
});

it("keeps stale run status and shared buttons private from unlinked Discord users", async () => {
  const select = spyOn(database, "select").mockImplementation(() => {
    const chain = {
      from: () => chain,
      innerJoin: () => chain,
      where: () => chain,
      limit: async () => [],
    };
    return chain;
  });
  try {
    const response = await handleDiscordInteraction({
      type: 3,
      user: { id: "discord-user" },
      data: { custom_id: `devorbit:approve:${userId}:${orgId}` },
    });
    expect(response).toMatchObject({ type: 4, data: { flags: 64 } });
    expect(JSON.stringify(response)).not.toContain("cancelled");
    expect(select).toHaveBeenCalledTimes(1);
  } finally {
    select.mockRestore();
  }
});
