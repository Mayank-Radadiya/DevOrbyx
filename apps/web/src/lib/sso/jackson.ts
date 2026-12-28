import controllers, { type SAMLJackson } from "@boxyhq/saml-jackson";

const PRODUCT = "devorbit";

// The SAML callback is a cross-site POST. SameSite=None requires Secure.
export const SSO_VERIFIER_COOKIE = "__Host-devorbit-sso-verifier";
export const SSO_VERIFIER_COOKIE_OPTIONS = {
  path: "/",
  httpOnly: true,
  secure: true,
  sameSite: "none",
} as const;

let cached: Promise<SAMLJackson> | null = null;

export const getSsoProduct = () => PRODUCT;

export function getAppBaseUrl(): string {
  return (
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.BETTER_AUTH_URL ||
    (process.env.NODE_ENV === "production" ? "https://app.devorbit.io" : "http://localhost:3000")
  );
}

export function getSsoCallbackPath(): string {
  return "/api/auth/sso/callback";
}

export function getSsoCallbackUrl(): string {
  return `${getAppBaseUrl()}${getSsoCallbackPath()}`;
}

/**
 * Singleton Jackson service instance. Backed by Redis for its transient
 * stores (auth sessions, codes); durable connection records live in our
 * own `sso_connections` table and are passed through per-request.
 */
export function getJacksonService(): Promise<SAMLJackson> {
  if (!cached) {
    cached = controllers({
      externalUrl: getAppBaseUrl(),
      samlPath: getSsoCallbackPath(),
      oidcPath: getSsoCallbackPath(),
      db:
        process.env.JACKSON_DB_ENGINE === "mem"
          ? // ponytail: in-memory store for E2E; swap to redis/sql in prod via JACKSON_DB_ENGINE
            { engine: "mem" }
          : {
              engine: "redis",
              url: process.env.REDIS_URL || "redis://localhost:6379",
            },
      noAnalytics: true,
    });
  }
  return cached;
}
