import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { isInboundEmailIntakeEnabled } from "./email-feature";

const action = "intake:create";
const subjectTag = "devorbit-intake";
const tokenPattern = String.raw`([\w-]{1,1024})\.([\w-]{43})`;
const tokenPrefix = new RegExp(String.raw`^(?:re:\s*)*\[${subjectTag}:${tokenPattern}\]\s*`, "i");
const exactToken = new RegExp(`^${tokenPattern}$`);
const ttlSecondsMax = 300;
const maxSubjectBytes = 900;

function hasLineBreak(value: string): boolean {
  return value.includes("\r") || value.includes("\n");
}

/** Validates a single mailbox suitable for an intake email address header. */
export const intakeEmailAddressSchema = z
  .string()
  .email()
  .refine((value) => !hasLineBreak(value));

const claimsSchema = z.object({
  action: z.literal(action),
  orgId: z.string().uuid(),
  userId: z.string().uuid(),
  email: intakeEmailAddressSchema,
  exp: z.number().int().positive(),
});

type IntakeEmailActor = Pick<z.infer<typeof claimsSchema>, "orgId" | "userId" | "email">;

function getSigningSecret(): string | undefined {
  return process.env.INBOUND_EMAIL_TOKEN_SECRET?.trim();
}

function signPayload(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

/** Issues a short-lived authorization for an active, verified intake actor. */
export function issueInboundEmailToken(
  actor: IntakeEmailActor,
  ttlSeconds = ttlSecondsMax
): string | null {
  const secret = getSigningSecret();
  if (!isInboundEmailIntakeEnabled() || !secret) return null;
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 1 || ttlSeconds > ttlSecondsMax) return null;

  const claims = claimsSchema.safeParse({
    ...actor,
    action,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  });
  if (!claims.success) return null;

  const payload = Buffer.from(JSON.stringify(claims.data), "utf8").toString("base64url");
  const token = `${payload}.${signPayload(payload, secret)}`;
  return exactToken.test(token) ? token : null;
}

/** Formats a single-line email subject with the signed token and room for reply prefixes. */
export function formatInboundIntakeSubject(token: string, subject: string): string | null {
  if (hasLineBreak(token) || !exactToken.test(token) || hasLineBreak(subject)) return null;
  const description = subject.trim();
  if (!description) return null;

  const formatted = `[${subjectTag}:${token}] ${description}`;
  return Buffer.byteLength(formatted, "utf8") <= maxSubjectBytes ? formatted : null;
}

/** Verifies the signed intake authorization carried in an email subject. */
export function verifyIntakeEmailToken(subject: string) {
  const secret = getSigningSecret();
  const trimmedSubject = subject.trim();
  const match = trimmedSubject.match(tokenPrefix);
  if (!secret || !match) return null;

  const [prefix, encodedClaims, signature] = match;
  const expected = signPayload(encodedClaims, secret);
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return null;

  let claims: unknown;
  try {
    claims = JSON.parse(Buffer.from(encodedClaims, "base64url").toString("utf8"));
  } catch {
    return null;
  }

  const parsed = claimsSchema.safeParse(claims);
  if (!parsed.success || parsed.data.exp <= Math.floor(Date.now() / 1000)) return null;

  const token = `${encodedClaims}.${signature}`;
  return {
    ...parsed.data,
    subject: trimmedSubject.slice(prefix.length).replaceAll(token, "[redacted]").trim(),
    token,
  };
}
