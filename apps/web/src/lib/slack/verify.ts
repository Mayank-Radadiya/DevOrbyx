import crypto from "node:crypto";

const REPLAY_TOLERANCE_SECONDS = 300; // 5-minute replay window per Task 166

/**
 * Verifies an inbound Slack request (Task 166).
 * Signature base string: `v0:{timestamp}:{rawBody}`, HMAC-SHA256 with
 * SLACK_SIGNING_SECRET, header format `v0=<hex>`. Fail closed on any
 * missing input, malformed timestamp, stale timestamp, or mismatch.
 */
export function verifySlackRequest(
  rawBody: string,
  timestamp: string | null | undefined,
  signature: string | null | undefined,
  secret: string | null | undefined
): boolean {
  if (!rawBody && rawBody !== "") return false;
  if (!timestamp || !signature || !secret) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || timestamp.trim() === "") return false;
  if (Math.abs(Math.floor(Date.now() / 1000) - ts) > REPLAY_TOLERANCE_SECONDS) return false;
  try {
    const expected = `v0=${crypto.createHmac("sha256", secret).update(`v0:${timestamp}:${rawBody}`, "utf8").digest("hex")}`;
    const sigBuf = Buffer.from(signature, "utf8");
    const expBuf = Buffer.from(expected, "utf8");
    if (sigBuf.length !== expBuf.length) return false;
    return crypto.timingSafeEqual(sigBuf, expBuf);
  } catch {
    return false;
  }
}
