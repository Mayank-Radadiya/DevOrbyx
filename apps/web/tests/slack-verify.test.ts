import { describe, expect, it } from "bun:test";
import { createHmac } from "node:crypto";
import { verifySlackRequest } from "@/lib/slack/verify";

const SECRET = "test_slack_signing_secret_32chars!!";

function sign(secret: string, ts: string, body: string): string {
  return `v0=${createHmac("sha256", secret).update(`v0:${ts}:${body}`, "utf8").digest("hex")}`;
}

const BODY = "payload=%7B%22type%22%3A%22block_actions%22%7D";

describe("Task 166: Slack request verification", () => {
  it("accepts a valid signature", () => {
    const ts = String(Math.floor(Date.now() / 1000));
    expect(verifySlackRequest(BODY, ts, sign(SECRET, ts, BODY), SECRET)).toBe(true);
  });

  it("rejects a body with a single character changed", () => {
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = sign(SECRET, ts, BODY);
    expect(verifySlackRequest(`${BODY}x`, ts, sig, SECRET)).toBe(false);
  });

  it("rejects timestamps older than 5 minutes (replay)", () => {
    const ts = String(Math.floor(Date.now() / 1000) - 301);
    expect(verifySlackRequest(BODY, ts, sign(SECRET, ts, BODY), SECRET)).toBe(false);
  });

  it("rejects missing inputs", () => {
    const ts = String(Math.floor(Date.now() / 1000));
    expect(verifySlackRequest(BODY, ts, null, SECRET)).toBe(false);
    expect(verifySlackRequest(BODY, null, sign(SECRET, ts, BODY), SECRET)).toBe(false);
    expect(verifySlackRequest(BODY, ts, sign(SECRET, ts, BODY), "")).toBe(false);
  });
});
