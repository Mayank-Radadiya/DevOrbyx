import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { DEFAULT_LEGAL_VERSION } from "../../../apps/web/src/lib/legal";

// Playwright always runs from the config directory (repo root); import.meta is
// unavailable because test files are transpiled to CJS.
export const ROOT_DIR = process.cwd();

const TEST_ENV_KEYS = [
  "DATABASE_URL",
  "E2E_DB_NAME",
  "AUTH_SECRET",
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_URL",
  "NEXT_PUBLIC_APP_URL",
  "NEXT_PUBLIC_CURRENT_LEGAL_VERSION",
  "SSE_TOKEN_SECRET",
] as const;

/** Minimal .env.test parser (KEY=VALUE lines, # comments). */
export function loadTestEnv(): Record<string, string> {
  const env: Record<string, string> = {};
  for (const line of readFileSync(resolve(ROOT_DIR, ".env.test"), "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    env[trimmed.slice(0, eq)] = trimmed.slice(eq + 1);
  }
  return env;
}

/**
 * .env.test values with real environment variables taking precedence, so CI
 * service containers can override credentials without editing the file.
 */
export function getTestEnv(): Record<string, string> {
  const file = loadTestEnv();
  for (const key of TEST_ENV_KEYS) {
    if (process.env[key]) file[key] = process.env[key];
  }
  file.NEXT_PUBLIC_CURRENT_LEGAL_VERSION ||= DEFAULT_LEGAL_VERSION;
  return file;
}

/**
 * Reproduces better-auth's signed session cookie value:
 * `${token}.${base64(HMAC-SHA256(token, secret))}`
 * (see better-auth dist/crypto/index.mjs makeSignature).
 */
export function signSessionToken(token: string, secret: string): string {
  const signature = createHmac("sha256", secret).update(token).digest("base64");
  return `${token}.${signature}`;
}
