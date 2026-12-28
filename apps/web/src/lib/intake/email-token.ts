import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const claimsSchema = z.object({
  action: z.literal("intake:create"),
  orgId: z.string().uuid(),
  userId: z.string().uuid(),
  email: z.string().email(),
  exp: z.number().int().positive(),
});

const tokenPrefix = /^(?:re:\s*)*\[devorbit-intake:([\w-]{1,1024})\.([\w-]{43})\]\s*/i;

/** Verifies the signed intake authorization carried in an email subject. */
export function verifyIntakeEmailToken(subject: string) {
  const secret = process.env.INBOUND_EMAIL_TOKEN_SECRET?.trim();
  const trimmedSubject = subject.trim();
  const match = trimmedSubject.match(tokenPrefix);
  if (!secret || !match) return null;

  const [prefix, encodedClaims, signature] = match;
  const expected = createHmac("sha256", secret).update(encodedClaims).digest("base64url");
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
