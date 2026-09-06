import {
  serverEnvSchema,
  clientEnvSchema,
  baseServerEnvSchema,
  validateEnv,
  type ServerEnv,
  type ClientEnv,
} from "@devorbyx/configs/env";

export {
  serverEnvSchema,
  clientEnvSchema,
  baseServerEnvSchema,
  validateEnv,
  type ServerEnv,
  type ClientEnv,
};

/**
 * Validated server-side environment variables for Next.js.
 * Strictly enforced at boot time.
 */
export function getServerEnv(): ServerEnv {
  return validateEnv();
}

/**
 * Validated client-side environment variables for Next.js.
 */
export function getClientEnv(): ClientEnv {
  return clientEnvSchema.parse({
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
    NEXT_PUBLIC_ENVIRONMENT: process.env.NEXT_PUBLIC_ENVIRONMENT,
    NEXT_PUBLIC_GITHUB_APP_SLUG: process.env.NEXT_PUBLIC_GITHUB_APP_SLUG,
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY,
    NEXT_PUBLIC_ANALYTICS_ID: process.env.NEXT_PUBLIC_ANALYTICS_ID,
    NEXT_PUBLIC_POSTHOG_KEY: process.env.NEXT_PUBLIC_POSTHOG_KEY,
    NEXT_PUBLIC_SENTRY_DSN: process.env.NEXT_PUBLIC_SENTRY_DSN,
    NEXT_PUBLIC_BYPASS_AUTH: process.env.NEXT_PUBLIC_BYPASS_AUTH,
  });
}

export const env = getServerEnv;
export default getServerEnv;
