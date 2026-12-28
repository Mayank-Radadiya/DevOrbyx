import { randomBytes, randomUUID } from "node:crypto";
import { mock } from "bun:test";
import { SignJWT } from "jose";
import { setCacheRedisClientForTesting } from "../../src/lib/redis-cache";

/** Installs a Redis test double with atomic SET NX and DEL behavior. */
export function mockGitHubStateStore() {
  const previous = process.env.GITHUB_INSTALL_STATE_SECRET;
  const secret = randomBytes(32).toString("hex");
  process.env.GITHUB_INSTALL_STATE_SECRET = secret;
  const keys = new Set<string>();
  const set = mock(async (key: string) => {
    if (keys.has(key)) return null;
    keys.add(key);
    return "OK";
  });
  const del = mock(async (key: string) => Number(keys.delete(key)));
  setCacheRedisClientForTesting({
    get: async (key) => (keys.has(key) ? "1" : null),
    set,
    del,
    scan: async () => ["0", []],
  });

  return {
    set,
    del,
    async state(
      userId: string,
      orgId: string,
      {
        action = "link",
        installationId,
        expiresIn = 600,
        forged = false,
        registered = true,
      }: {
        action?: string;
        installationId?: string;
        expiresIn?: number;
        forged?: boolean;
        registered?: boolean;
      } = {}
    ) {
      const nonce = randomUUID();
      if (registered) keys.add(`github:install-state:${nonce}`);
      const key = forged ? randomBytes(32) : new TextEncoder().encode(secret);
      return new SignJWT({ action, orgId, userId, nonce, installationId })
        .setProtectedHeader({ alg: "HS256" })
        .setExpirationTime(Math.floor(Date.now() / 1000) + expiresIn)
        .sign(key);
    },
    mockRestore() {
      setCacheRedisClientForTesting(null);
      if (previous === undefined) delete process.env.GITHUB_INSTALL_STATE_SECRET;
      else process.env.GITHUB_INSTALL_STATE_SECRET = previous;
    },
  };
}
