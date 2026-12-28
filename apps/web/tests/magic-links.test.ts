import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import * as rbac from "@/lib/rbac";
import {
  generateMagicLinkToken,
  verifyMagicLinkToken,
  consumeMagicLinkToken,
  isTokenUsed,
  markTokenUsed,
  resetMagicLinkStoreForTesting,
  ExpiredOrInvalidTokenError,
  ExpiredOrInvalidToken,
} from "@/lib/auth/magic-links";

describe("Task 178: Magic Links Token Lifecycle & Security", () => {
  const originalSecret = process.env.MAGIC_LINK_SECRET;
  const mockParams = {
    runId: "11111111-1111-1111-1111-111111111111",
    orgId: "22222222-2222-2222-2222-222222222222",
    userId: "33333333-3333-3333-3333-333333333333",
    action: "approve" as const,
  };

  beforeEach(() => {
    process.env.MAGIC_LINK_SECRET = crypto.randomUUID();
    spyOn(rbac, "getUserOrgRole").mockResolvedValue("maintainer");
    resetMagicLinkStoreForTesting();
  });

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.MAGIC_LINK_SECRET;
    else process.env.MAGIC_LINK_SECRET = originalSecret;
    spyOn(rbac, "getUserOrgRole").mockRestore();
  });

  it("The Magic Link Lifecycle Test: creates a signed approval token, validates signature, marks as used, and rejects on second presentation", async () => {
    // 1. Create a signed approval token
    const token = await generateMagicLinkToken(mockParams);
    expect(token).toBeDefined();
    expect(typeof token).toBe("string");

    // 2. Validate its signature and payload
    const payload = await verifyMagicLinkToken(token);
    expect(payload.runId).toBe(mockParams.runId);
    expect(payload.orgId).toBe(mockParams.orgId);
    expect(payload.userId).toBe(mockParams.userId);
    expect(payload.action).toBe("approve");
    expect(payload.jti).toBeDefined();
    expect(payload.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));

    // 3. Mark it as used / consume it
    const consumed = await consumeMagicLinkToken(token);
    expect(consumed.jti).toBe(payload.jti);

    // 4. Assert that presenting the same token a second time results in an ExpiredOrInvalidToken error
    expect(isTokenUsed(payload.jti)).resolves.toBe(true);
    await expect(verifyMagicLinkToken(token)).rejects.toThrow(ExpiredOrInvalidToken);
    await expect(consumeMagicLinkToken(token)).rejects.toThrow(ExpiredOrInvalidTokenError);
  });

  it("generates and verifies rejection tokens correctly", async () => {
    const token = await generateMagicLinkToken({
      ...mockParams,
      action: "reject",
    });

    const payload = await verifyMagicLinkToken(token);
    expect(payload.action).toBe("reject");
    expect(payload.runId).toBe(mockParams.runId);
  });

  it("rejects tampered tokens with ExpiredOrInvalidToken error", async () => {
    const validToken = await generateMagicLinkToken(mockParams);
    // Mutate signature part of the compact JWT (3rd dot-separated segment)
    const parts = validToken.split(".");
    expect(parts.length).toBe(3);
    const tamperedToken = `${parts[0]}.${parts[1]}.tampered_signature_payload`;

    await expect(verifyMagicLinkToken(tamperedToken)).rejects.toThrow(ExpiredOrInvalidToken);
  });

  it("rejects expired tokens cleanly", async () => {
    // Create token that expired 10 seconds ago
    const expiredToken = await generateMagicLinkToken({
      ...mockParams,
      expiresInSeconds: -10,
    });

    await expect(verifyMagicLinkToken(expiredToken)).rejects.toThrow(ExpiredOrInvalidToken);
  });

  it("rejects non-string or malformed token strings", async () => {
    await expect(verifyMagicLinkToken("")).rejects.toThrow(ExpiredOrInvalidToken);
    await expect(verifyMagicLinkToken("invalid.token")).rejects.toThrow(ExpiredOrInvalidToken);
    // @ts-expect-error testing invalid argument type
    await expect(verifyMagicLinkToken(null)).rejects.toThrow(ExpiredOrInvalidToken);
  });

  it("markTokenUsed correctly prevents re-use of JTI", async () => {
    const jti = crypto.randomUUID();
    expect(await isTokenUsed(jti)).toBe(false);

    await markTokenUsed(jti, 3600);
    expect(await isTokenUsed(jti)).toBe(true);
  });
});
