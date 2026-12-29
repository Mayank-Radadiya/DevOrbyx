import { afterEach, beforeEach, describe, expect, it, mock, spyOn } from "bun:test";
import { createHmac } from "node:crypto";

mock.module("server-only", () => ({}));
const emailToken = await import("../src/lib/intake/email-token");

const now = 1_800_000_000;
const secret = "local-token-fixture";
const actor = {
  orgId: "aaaaaaaa-1111-4111-8111-111111111111",
  userId: "bbbbbbbb-2222-4222-8222-222222222222",
  email: "Contributor@example.com",
};
const claims = { action: "intake:create", ...actor, exp: now + 300 } as const;
const originalEnv = { ...process.env };

function signFixture(overrides: Record<string, unknown> = {}) {
  const payload = Buffer.from(JSON.stringify({ ...claims, ...overrides })).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

const subjectFor = (token: string) => `[devorbit-intake:${token}] Describe the incident`;

function changeFirstByte(value: string) {
  return (value.startsWith("A") ? "B" : "A") + value.slice(1);
}

describe("Intake email token contract", () => {
  beforeEach(() => {
    process.env.INBOUND_EMAIL_INTAKE_ENABLED = "true";
    process.env.INBOUND_EMAIL_TOKEN_SECRET = `  ${secret}  `;
    spyOn(Date, "now").mockReturnValue(now * 1000);
  });

  afterEach(() => {
    mock.restore();
    process.env = { ...originalEnv };
  });

  it("issues exactly the PR #60 payload and signature with a 300 second default", () => {
    expect(emailToken.issueInboundEmailToken(actor) === signFixture()).toBe(true);
  });

  it("accepts the issued token in plain and case-varied reply subjects until its expiry", () => {
    const token = emailToken.issueInboundEmailToken(actor);
    if (!token) throw new Error("Expected an intake token");
    const subject = emailToken.formatInboundIntakeSubject(token, " Describe the incident ");
    expect(subject).toBe(subjectFor(token));
    for (const value of [
      subject,
      `  Re: rE: ${subject?.replace("devorbit-intake", "DEVORBIT-INTAKE")}`,
    ]) {
      expect(emailToken.verifyIntakeEmailToken(value ?? "")).toEqual({
        ...claims,
        subject: "Describe the incident",
        token,
      });
    }

    for (const elapsed of [299, 300, 301]) {
      spyOn(Date, "now").mockReturnValue((now + elapsed) * 1000);
      expect(Boolean(emailToken.verifyIntakeEmailToken(subject ?? ""))).toBe(elapsed === 299);
    }
  });

  it("accepts an explicit one-second TTL", () => {
    expect(emailToken.issueInboundEmailToken(actor, 1) === signFixture({ exp: now + 1 })).toBe(
      true
    );
  });

  for (const ttl of [0, -1, 1.5, 301, NaN, Infinity]) {
    it(`rejects invalid TTL ${ttl}`, () => {
      expect(emailToken.issueInboundEmailToken(actor, ttl)).toBeNull();
    });
  }

  for (const invalid of [
    { orgId: "not-a-uuid" },
    { userId: "not-a-uuid" },
    { email: "invalid-email" },
    { email: "Contributor@example.com\r\nBcc: third@example.com" },
    { email: "Contributor@example.com\n" },
  ]) {
    it(`rejects invalid actor claims for ${JSON.stringify(invalid)}`, () => {
      expect(emailToken.issueInboundEmailToken({ ...actor, ...invalid })).toBeNull();
      expect(emailToken.verifyIntakeEmailToken(subjectFor(signFixture(invalid)))).toBeNull();
    });
  }

  it("rejects blank/missing secrets and signatures signed with a different secret", () => {
    const subject = subjectFor(signFixture());
    process.env.INBOUND_EMAIL_TOKEN_SECRET = "wrong-secret";
    expect(emailToken.verifyIntakeEmailToken(subject)).toBeNull();

    process.env.INBOUND_EMAIL_TOKEN_SECRET = "  ";
    expect(emailToken.issueInboundEmailToken(actor)).toBeNull();
    expect(emailToken.verifyIntakeEmailToken(subject)).toBeNull();

    delete process.env.INBOUND_EMAIL_TOKEN_SECRET;
    expect(emailToken.issueInboundEmailToken(actor)).toBeNull();
    expect(emailToken.verifyIntakeEmailToken(subject)).toBeNull();
  });

  it("rejects issuance when the feature is disabled", () => {
    delete process.env.INBOUND_EMAIL_INTAKE_ENABLED;
    expect(emailToken.issueInboundEmailToken(actor)).toBeNull();
  });

  it("rejects modified payload and signature bytes", () => {
    const [payload, signature] = signFixture().split(".");
    expect(
      emailToken.verifyIntakeEmailToken(subjectFor(`${changeFirstByte(payload)}.${signature}`))
    ).toBeNull();
    expect(
      emailToken.verifyIntakeEmailToken(subjectFor(`${payload}.${changeFirstByte(signature)}`))
    ).toBeNull();
  });

  it("rejects correctly signed claims for a different action", () => {
    expect(
      emailToken.verifyIntakeEmailToken(subjectFor(signFixture({ action: "intake:confirm" })))
    ).toBeNull();
  });

  it("rejects blank, injected or oversized subjects and invalid token syntax", () => {
    const token = signFixture();
    for (const subject of ["  ", "Line\rBcc: attacker@example.com", "Line\n", "é".repeat(400)]) {
      expect(emailToken.formatInboundIntakeSubject(token, subject)).toBeNull();
    }
    expect(emailToken.formatInboundIntakeSubject(`${token}\r\n`, "Safe subject")).toBeNull();
  });
});
