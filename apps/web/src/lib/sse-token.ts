import { SignJWT, jwtVerify } from "jose";

const TOKEN_TTL_SECONDS = 300;

function secretKey(): Uint8Array {
  const secret = process.env.SSE_TOKEN_SECRET;
  if (!secret) {
    throw new Error("SSE_TOKEN_SECRET is not configured");
  }
  return new TextEncoder().encode(secret);
}

export interface SseTokenClaims {
  runId: string;
  orgId: string;
}

export async function signRunEventsToken(claims: SseTokenClaims): Promise<string> {
  return new SignJWT({ runId: claims.runId, orgId: claims.orgId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${TOKEN_TTL_SECONDS}s`)
    .sign(secretKey());
}

export async function verifyRunEventsToken(token: string): Promise<SseTokenClaims | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey());
    if (typeof payload.runId !== "string" || typeof payload.orgId !== "string") {
      return null;
    }
    return { runId: payload.runId, orgId: payload.orgId };
  } catch {
    return null;
  }
}

export function relayEventsUrl(relayBase: string, runId: string, token: string): string {
  return `${relayBase.replace(/\/$/, "")}/events?runId=${encodeURIComponent(runId)}&token=${encodeURIComponent(token)}`;
}
