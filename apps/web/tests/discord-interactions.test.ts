import { describe, expect, it } from "bun:test";
import {
  buildApprovalMessage,
  customIdFor,
  parseApprovalCustomId,
  parseInteraction,
  signTestInteraction,
  verifyDiscordRequest,
} from "@/lib/discord/interactions";

const RUN_ID = "c3333333-3333-3333-3333-333333333333";
const ORG_ID = "b2222222-2222-2222-2222-222222222222";

describe("Discord interactions (Task 177)", () => {
  it("round-trips a real Ed25519 signature, rejects tampered bodies", () => {
    const ts = String(Math.floor(Date.now() / 1000));
    const body = JSON.stringify({ type: 1 });
    const { publicKeyHex, signatureHex } = signTestInteraction(ts, body);
    expect(verifyDiscordRequest({ publicKeyHex, signatureHex, timestamp: ts, rawBody: body })).toBe(
      true
    );
    expect(
      verifyDiscordRequest({
        publicKeyHex,
        signatureHex,
        timestamp: ts,
        rawBody: `${body} `,
      })
    ).toBe(false);
    expect(
      verifyDiscordRequest({
        publicKeyHex: "00".repeat(32),
        signatureHex,
        timestamp: ts,
        rawBody: body,
      })
    ).toBe(false);
  });

  it("parses approval custom_ids, rejects forged/short ones (fail closed)", () => {
    expect(
      parseApprovalCustomId(customIdFor({ action: "approve", runId: RUN_ID, orgId: ORG_ID }))
    ).toEqual({ action: "approve", runId: RUN_ID, orgId: ORG_ID });
    expect(parseApprovalCustomId("devorbit:approve:not-a-uuid:" + ORG_ID)).toBeNull();
    expect(parseApprovalCustomId("devorbit:merge:" + RUN_ID + ":" + ORG_ID)).toBeNull();
    expect(parseApprovalCustomId("")).toBeNull();
  });

  it("rejects malformed interaction payloads via zod", () => {
    expect(parseInteraction({ type: 1 })).not.toBeNull();
    expect(parseInteraction({ type: "ping" })).toBeNull();
    expect(parseInteraction(null)).toBeNull();
  });

  it("builds an approval message with both buttons carrying run+org identity", () => {
    const msg = buildApprovalMessage({
      title: "Fix login",
      planSummary: "Patch session refresh.",
      estimatedCost: "$0.42",
      runId: RUN_ID,
      orgId: ORG_ID,
    });
    const ids = msg.components![0]!.components.map((c) => c.custom_id);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toContain(RUN_ID);
    expect(ids[1]).toContain(ORG_ID);
    expect(msg.content).toContain("$0.42");
  });
});
