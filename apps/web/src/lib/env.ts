import {
  serverEnvSchema,
  clientEnvSchema,
  type ServerEnv,
  type ClientEnv,
} from "@devorbyx/configs/env";

/**
 * Validated server-side environment variables for Next.js.
 * Only import this in server environments (API routes, server actions, server components).
 */
export function getServerEnv(): ServerEnv {
  return serverEnvSchema.parse(process.env);
}

/**
 * Validated client-side environment variables for Next.js.
 * Safe to import in client components.
 */
export function getClientEnv(): ClientEnv {
  return clientEnvSchema.parse({
    NEXT_PUBLIC_APP_URL: process.env.NEXT_PUBLIC_APP_URL,
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
    NEXT_PUBLIC_ENVIRONMENT: process.env.NEXT_PUBLIC_ENVIRONMENT,
    NEXT_PUBLIC_GITHUB_APP_SLUG: process.env.NEXT_PUBLIC_GITHUB_APP_SLUG,
  });
}
