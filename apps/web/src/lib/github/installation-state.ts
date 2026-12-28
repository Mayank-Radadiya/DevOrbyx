import { randomUUID } from "node:crypto";
import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";
import { ApiError, ForbiddenError } from "@/lib/exceptions";
import { ensureCacheRedisConnected, getCacheRedisClient } from "@/lib/redis-cache";

const STATE_TTL_SECONDS = 600;
const nonceKey = (nonce: string) => `github:install-state:${nonce}`;
const claimsSchema = z.object({
  userId: z.string().uuid(),
  orgId: z.string().uuid(),
  action: z.enum(["link", "onboarding", "provision"]),
  installationId: z.string().optional(),
  exp: z.number().int(),
  nonce: z.string().uuid(),
});

type StateClaims = z.infer<typeof claimsSchema>;
type StateIntent = Pick<StateClaims, "userId" | "orgId"> &
  ({ action: "link" | "onboarding" } | { action: "provision"; installationId: string });

function stateUnavailable() {
  return new ApiError(
    503,
    "GITHUB_INSTALL_STATE_UNAVAILABLE",
    "GitHub setup is temporarily unavailable"
  );
}

function signingKey(): Uint8Array {
  const secret = process.env.GITHUB_INSTALL_STATE_SECRET?.trim();
  if (!secret || secret.length < 32) throw stateUnavailable();
  return new TextEncoder().encode(secret);
}

async function nonceStore() {
  const redis = getCacheRedisClient();
  if (!redis) throw stateUnavailable();
  await ensureCacheRedisConnected(redis);
  return redis;
}

/** Signs a ten-minute install intent and registers its nonce in shared Redis. */
export async function issueGitHubInstallState(intent: StateIntent): Promise<string> {
  const key = signingKey();
  const nonce = randomUUID();
  const state = await new SignJWT({ ...intent, nonce })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime(`${STATE_TTL_SECONDS}s`)
    .sign(key);

  try {
    const redis = await nonceStore();
    if ((await redis.set(nonceKey(nonce), "1", "EX", STATE_TTL_SECONDS, "NX")) === "OK") {
      return state;
    }
  } catch {
    throw stateUnavailable();
  }
  throw stateUnavailable();
}

/** Validates GitHub install state and its actor before a callback can use the claims. */
export async function readGitHubInstallState(token: unknown, userId: string): Promise<StateClaims> {
  if (typeof token !== "string" || !token || token.length > 1024) {
    throw new ForbiddenError("Invalid GitHub installation state. Start again from DevOrbit.");
  }
  const key = signingKey();
  try {
    const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
    const claims = claimsSchema.safeParse(payload);
    if (claims.success && claims.data.userId === userId) return claims.data;
  } catch {
    // JWT parsing and expiration failures have the same public response.
  }
  throw new ForbiddenError(
    "Invalid or expired GitHub installation state. Start again from DevOrbit."
  );
}

/** Consumes a registered nonce atomically, rejecting replays and unavailable stores. */
export async function consumeGitHubInstallState(nonce: string): Promise<void> {
  let deleted: unknown;
  try {
    const redis = await nonceStore();
    deleted = await redis.del(nonceKey(nonce));
  } catch {
    throw stateUnavailable();
  }
  if (deleted !== 1) {
    throw new ForbiddenError(
      "GitHub installation state was already used or expired. Start again from DevOrbit."
    );
  }
}
