import { SignJWT } from "jose";

const TOKEN_TTL_SECONDS = 300;

function secretKey(): Uint8Array {
  const secret = process.env.SSE_TOKEN_SECRET?.trim();
  if (!secret) {
    throw new Error("SSE_TOKEN_SECRET is not configured");
  }
  return new TextEncoder().encode(secret);
}

export interface SseTokenClaims {
  runId: string;
  orgId: string;
}

/** Signs a relay credential scoped to one authorized run. */
export async function signRunEventsToken(claims: SseTokenClaims): Promise<string> {
  return new SignJWT({ runId: claims.runId, orgId: claims.orgId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${TOKEN_TTL_SECONDS}s`)
    .sign(secretKey());
}

export function relayEventsUrl(relayBase: string, runId: string, token: string): string {
  return `${relayBase.replace(/\/$/, "")}/events?runId=${encodeURIComponent(runId)}&token=${encodeURIComponent(token)}`;
}
