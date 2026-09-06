import { z } from "zod";

/**
 * Server-side environment variables schema.
 * Defines required and optional runtime configuration across Next.js, API, and agent services.
 */
export const serverEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  ENVIRONMENT: z.enum(["development", "staging", "production"]).default("development"),

  // Infrastructure Services
  DATABASE_URL: z.string().url().default("postgresql://devorbyx:devorbyx@localhost:5432/devorbyx"),
  REDIS_URL: z.string().url().default("redis://localhost:6379"),
  TEMPORAL_ADDRESS: z.string().default("localhost:7233"),

  // Service Ports
  PORT_WEB: z.coerce.number().default(3000),
  PORT_API: z.coerce.number().default(4000),
  PORT_AGENT: z.coerce.number().default(8000),

  // Secrets Management Providers
  VAULT_ADDR: z.string().url().default("http://127.0.0.1:8200"),
  VAULT_TOKEN: z.string().optional().default("devorbyx-vault-root-token"),
  VAULT_PATH: z.string().default("devorbyx/dev"),

  // Auth & Cryptographic Keys
  AUTH_SECRET: z.string().min(16).default("devorbyx_dev_auth_secret_32chars_long_key!!"),
  BETTER_AUTH_SECRET: z
    .string()
    .min(16)
    .optional()
    .default("devorbyx_dev_better_auth_secret_32chars_min!!"),
  BETTER_AUTH_URL: z.string().url().optional().default("http://localhost:3000"),
  JWT_SECRET: z.string().min(16).default("devorbyx_dev_jwt_secret_32chars_long_key!!"),
  ENCRYPTION_KEY: z.string().min(16).default("devorbyx_dev_aes_key_32chars_secure!!"),
  INTERNAL_API_SECRET: z
    .string()
    .min(16)
    .optional()
    .default("devorbyx_dev_internal_api_secret_32chars_long!!"),

  // GitHub App Integration (Task 41 / GitHub App Registration)
  GITHUB_APP_ID: z.string().optional(),
  GITHUB_APP_PRIVATE_KEY: z.string().optional(),
  GITHUB_APP_WEBHOOK_SECRET: z.string().optional(),
  GITHUB_WEBHOOK_SECRET: z.string().optional(),
  GITHUB_CLIENT_ID: z.string().optional(),
  GITHUB_CLIENT_SECRET: z.string().optional(),

  // GitHub App Public Config
  NEXT_PUBLIC_GITHUB_APP_SLUG: z.string().optional().default("devorbit-local"),

  // Developer Feedback (Task 91): dedicated repo receiving user-submitted issue reports
  FEEDBACK_REPO_FULL_NAME: z
    .string()
    .regex(/^[^/\s]+\/[^/\s]+$/, "FEEDBACK_REPO_FULL_NAME must be in 'owner/repo' format")
    .optional(),
  FEEDBACK_INSTALLATION_ID: z
    .string()
    .regex(/^\d+$/, "FEEDBACK_INSTALLATION_ID must be a numeric GitHub App installation ID")
    .optional(),

  // LLM Providers & Proxies
  ANTHROPIC_API_KEY: z.string().optional(),
  OPENAI_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  LITELLM_PROXY_URL: z.string().url().optional().default("http://localhost:4000"),
  LITELLM_MASTER_KEY: z.string().optional(),

  // Billing (Stripe / Epic 8)
  STRIPE_SECRET_KEY: z.string().optional(),
  NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: z.string().optional(),

  // Slack App Integration (Task 164: OAuth installation flow)
  SLACK_CLIENT_ID: z.string().optional(),
  SLACK_CLIENT_SECRET: z.string().optional(),
  SLACK_STATE_SECRET: z.string().min(16).optional(),
  SLACK_REDIRECT_URI: z.string().url().optional(),
  // Slack request verification (Task 166: interactivity webhook HMAC)
  SLACK_SIGNING_SECRET: z.string().min(16).optional(),
});

/**
 * Client-side (public) environment variables schema.
 */
export const clientEnvSchema = z.object({
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_API_URL: z.string().url().default("http://localhost:4000"),
  NEXT_PUBLIC_ENVIRONMENT: z.enum(["development", "staging", "production"]).default("development"),
  NEXT_PUBLIC_GITHUB_APP_SLUG: z.string().optional().default("devorbit-local"),
});

export type ServerEnv = z.infer<typeof serverEnvSchema>;
export type ClientEnv = z.infer<typeof clientEnvSchema>;

/**
 * Validates and returns parsed environment variables.
 * Logs a clean diagnostic error if validation fails in non-dev mode.
 */
export function validateEnv(customEnv?: Record<string, string | undefined>): ServerEnv {
  const envToValidate = customEnv || process.env;
  const parsed = serverEnvSchema.safeParse(envToValidate);

  if (!parsed.success) {
    console.error("❌ Environment validation error:");
    console.error(JSON.stringify(parsed.error.format(), null, 2));
    if (process.env.NODE_ENV === "production") {
      throw new Error("Invalid production environment configuration");
    }
  }

  return parsed.success ? parsed.data : (serverEnvSchema.parse({}) as ServerEnv);
}
