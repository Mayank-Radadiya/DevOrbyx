import { describe, expect, it, beforeEach } from "bun:test";
import crypto from "crypto";
import { eq } from "drizzle-orm";
import { db, orgs, scimTokens } from "@/db";
import {
  createScimToken,
  generateRawScimToken,
  getScimTokenForOrg,
  hashScimToken,
  revokeScimToken,
  verifyScimToken,
  SCIM_TOKEN_PREFIX,
} from "@/lib/scim";

describe("Task 117: SCIM 2.0 Token Generation, Hashing & Verification", () => {
  let enterpriseOrgId: string;
  let proOrgId: string;

  beforeEach(async () => {
    enterpriseOrgId = crypto.randomUUID();
    proOrgId = crypto.randomUUID();

    await db.insert(orgs).values([
      {
        id: enterpriseOrgId,
        name: "Acme Enterprise",
        slug: `acme-ent-${crypto.randomUUID()}`,
        plan: "enterprise",
      },
      {
        id: proOrgId,
        name: "Pro Startup",
        slug: `pro-startup-${crypto.randomUUID()}`,
        plan: "pro",
      },
    ]);
  });

  it("generates a raw token with do_scim_ prefix and 64 hex characters of entropy", () => {
    const rawToken = generateRawScimToken();
    expect(rawToken.startsWith(SCIM_TOKEN_PREFIX)).toBe(true);
    expect(rawToken.length).toBe(72); // 8 ("do_scim_") + 64 hex chars
    expect(rawToken).toMatch(/^do_scim_[0-9a-f]{64}$/);
  });

  it("hashes tokens deterministically using SHA-256", () => {
    const rawToken = generateRawScimToken();
    const expected = crypto.createHash("sha256").update(rawToken).digest("hex");
    const actual = hashScimToken(rawToken);

    expect(actual).toBe(expected);
    expect(actual.length).toBe(64);
    expect(actual).not.toBe(rawToken);
  });

  it("creates a SCIM token in DB storing only the hash and returning raw token once", async () => {
    const result = await createScimToken(enterpriseOrgId);

    expect(result.id).toBeDefined();
    expect(result.orgId).toBe(enterpriseOrgId);
    expect(result.token.startsWith(SCIM_TOKEN_PREFIX)).toBe(true);
    expect(result.prefix).toBe(result.token.slice(0, 16));

    // Verify DB does not contain the raw token
    const [stored] = await db.select().from(scimTokens).where(eq(scimTokens.id, result.id));

    expect(stored).toBeDefined();
    expect(stored.tokenHash).toBe(hashScimToken(result.token));
    expect(stored.tokenHash).not.toBe(result.token);
  });

  it("verifies a valid token for an enterprise organization", async () => {
    const created = await createScimToken(enterpriseOrgId);

    const auth = await verifyScimToken(created.token, enterpriseOrgId);
    expect(auth.valid).toBe(true);
    expect(auth.org).toBeDefined();
    expect(auth.org?.id).toBe(enterpriseOrgId);
    expect(auth.org?.plan).toBe("enterprise");
  });

  it("rejects tokens with invalid format or missing prefix", async () => {
    const invalidAuth = await verifyScimToken("invalid_token_format", enterpriseOrgId);
    expect(invalidAuth.valid).toBe(false);
    expect(invalidAuth.statusCode).toBe(401);

    const nullAuth = await verifyScimToken(null, enterpriseOrgId);
    expect(nullAuth.valid).toBe(false);
    expect(nullAuth.statusCode).toBe(401);
  });

  it("rejects valid token if presented for a different organization ID", async () => {
    const created = await createScimToken(enterpriseOrgId);

    const otherOrgId = crypto.randomUUID();
    const auth = await verifyScimToken(created.token, otherOrgId);

    expect(auth.valid).toBe(false);
    expect(auth.statusCode).toBe(404);
  });

  it("rejects SCIM token verification if organization is not on the Enterprise plan", async () => {
    const created = await createScimToken(proOrgId);

    const auth = await verifyScimToken(created.token, proOrgId);
    expect(auth.valid).toBe(false);
    expect(auth.statusCode).toBe(403);
    expect(auth.error).toContain("Enterprise");
  });

  it("revokes a SCIM token and invalidates future verification attempts", async () => {
    const created = await createScimToken(enterpriseOrgId);

    const revoked = await revokeScimToken(enterpriseOrgId, created.id);
    expect(revoked).toBe(true);

    const authAfterRevoke = await verifyScimToken(created.token, enterpriseOrgId);
    expect(authAfterRevoke.valid).toBe(false);
    expect(authAfterRevoke.statusCode).toBe(401);

    const metadata = await getScimTokenForOrg(enterpriseOrgId);
    expect(metadata).toBeNull();
  });
});
