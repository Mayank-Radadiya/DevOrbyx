import { z } from "zod";

const isTruthy = (val: unknown): boolean =>
  val === true || val === "true" || val === "1" || val === "yes";

/**
 * Base server-side environment variables schema.
 * Defines required and optional runtime configuration across Next.js, API, and agent services.
 */
export const baseServerEnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  ENVIRONMENT: z.enum(["development", "staging", "production"]).default("development"),

  // Infrastructure Services
  DATABASE_URL: z.string().url().default("postgresql://devorbyx:devorbyx@localhost:5432/devorbyx"),
  DATABASE_POOLED_URL: z.string().url().optional(),
  REDIS_URL: z.string().url().default("redis://localhost:6379"),
  TEMPORAL_ADDRESS: z.string().default("localhost:7233"),
  TEMPORAL_NAMESPACE: z.string().default("default"),
  TEMPORAL_CLOUD_API_KEY: z.string().optional(),

  // Service Ports
  PORT_WEB: z.coerce.number().default(3000),
  PORT_API: z.coerce.number().default(4000),
  PORT_AGENT: z.coerce.number().default(8000),

  // Secrets Management Providers
  VAULT_ADDR: z.string().url().default("http://127.0.0.1:8200"),
  VAULT_TOKEN: z.string().optional().default("devorbyx-vault-root-token"),
  VAULT_PATH: z.string().default("devorbyx/dev"),
  DOPPLER_TOKEN: z.string().optional(),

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
  GITHUB_INSTALL_STATE_SECRET: z.string().optional(),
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
  STRIPE_WEBHOOK_SECRET: z.string().optional(),

  // Slack App Integration (Task 164: OAuth installation flow)
  SLACK_CLIENT_ID: z.string().optional(),
  SLACK_CLIENT_SECRET: z.string().optional(),
  SLACK_STATE_SECRET: z.string().min(16).optional(),
  SLACK_REDIRECT_URI: z.string().url().optional(),
  // Slack request verification (Task 166: interactivity webhook HMAC)
  SLACK_SIGNING_SECRET: z.string().min(16).optional(),

  // S3 Storage Integration
  S3_BUCKET: z.string().optional(),
  S3_REGION: z.string().optional().default("us-east-1"),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  S3_ENDPOINT_URL: z.string().optional(),
  AWS_S3_BUCKET: z.string().optional(),
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),
  AWS_REGION: z.string().optional(),

  // Optional Analytics & Observability (must be strictly optional to avoid crashing if removed)
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  NEXT_PUBLIC_API_URL: z.string().url().default("http://localhost:4000"),
  NEXT_PUBLIC_ENVIRONMENT: z.enum(["development", "staging", "production"]).default("development"),
  NEXT_PUBLIC_ANALYTICS_ID: z.string().optional(),
  NEXT_PUBLIC_POSTHOG_KEY: z.string().optional(),
  SENTRY_DSN: z.string().optional(),
  NEXT_PUBLIC_SENTRY_DSN: z.string().optional(),

  // Development Bypass Flags (MUST NEVER be active in production)
  NEXT_PUBLIC_BYPASS_AUTH: z.union([z.string(), z.boolean()]).optional(),
  MOCK_LLM_RESPONSES: z.union([z.string(), z.boolean()]).optional(),
  BYPASS_AUTH: z.union([z.string(), z.boolean()]).optional(),
  MOCK_SERVICES: z.union([z.string(), z.boolean()]).optional(),
});

/**
 * Enhanced server-side environment variables schema with strict production assertions.
 * When NODE_ENV === 'production', guarantees test keys, mock keys, and bypasses are rejected.
 */
export const serverEnvSchema = baseServerEnvSchema.superRefine((data, ctx) => {
  const isProduction = data.NODE_ENV === "production" || data.ENVIRONMENT === "production";

  if (!isProduction) {
    return;
  }

  // 1. Stripe Live Mode Enforcement
  if (data.STRIPE_SECRET_KEY) {
    if (data.STRIPE_SECRET_KEY.startsWith("sk_test_")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["STRIPE_SECRET_KEY"],
        message: "Stripe key must start with sk_live_ in production (received sk_test_)",
      });
    } else if (!data.STRIPE_SECRET_KEY.startsWith("sk_live_")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["STRIPE_SECRET_KEY"],
        message: "Stripe secret key must start with sk_live_ in production",
      });
    }
  }

  if (data.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY) {
    if (data.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY.startsWith("pk_test_")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY"],
        message:
          "Stripe publishable key must start with pk_live_ in production (received pk_test_)",
      });
    } else if (!data.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY.startsWith("pk_live_")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY"],
        message: "Stripe publishable key must start with pk_live_ in production",
      });
    }
  }

  // 2. Development Bypass Flags Rejection
  if (isTruthy(data.NEXT_PUBLIC_BYPASS_AUTH)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["NEXT_PUBLIC_BYPASS_AUTH"],
      message: "NEXT_PUBLIC_BYPASS_AUTH cannot be enabled in production",
    });
  }

  if (isTruthy(data.MOCK_LLM_RESPONSES)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["MOCK_LLM_RESPONSES"],
      message: "MOCK_LLM_RESPONSES cannot be enabled in production",
    });
  }

  if (isTruthy(data.BYPASS_AUTH)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["BYPASS_AUTH"],
      message: "BYPASS_AUTH cannot be enabled in production",
    });
  }

  if (isTruthy(data.MOCK_SERVICES)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["MOCK_SERVICES"],
      message: "MOCK_SERVICES cannot be enabled in production",
    });
  }

  // 3. Infrastructure Localhost Rejection
  if (data.DATABASE_URL.includes("localhost") || data.DATABASE_URL.includes("127.0.0.1")) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["DATABASE_URL"],
      message: "DATABASE_URL cannot point to localhost or 127.0.0.1 in production",
    });
  }

  if (data.DATABASE_URL.includes("devorbyx:devorbyx@localhost:5432")) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["DATABASE_URL"],
      message: "DATABASE_URL cannot use default development credentials in production",
    });
  }

  if (data.REDIS_URL.includes("localhost") || data.REDIS_URL.includes("127.0.0.1")) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["REDIS_URL"],
      message: "REDIS_URL cannot point to localhost or 127.0.0.1 in production",
    });
  }

  if (data.TEMPORAL_ADDRESS.includes("localhost") || data.TEMPORAL_ADDRESS.includes("127.0.0.1")) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["TEMPORAL_ADDRESS"],
      message: "TEMPORAL_ADDRESS cannot point to localhost or 127.0.0.1 in production",
    });
  }

  // 4. Cryptographic Secret Placeholders
  const devPlaceholders = [
    "devorbyx_dev",
    "replace_in_prod",
    "must_be_set_in_vault",
    "devorbyx_stg",
  ];

  for (const placeholder of devPlaceholders) {
    if (data.AUTH_SECRET?.includes(placeholder)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["AUTH_SECRET"],
        message: "AUTH_SECRET contains development placeholder in production",
      });
      break;
    }
  }

  for (const placeholder of devPlaceholders) {
    if (data.JWT_SECRET?.includes(placeholder)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["JWT_SECRET"],
        message: "JWT_SECRET contains development placeholder in production",
      });
      break;
    }
  }

  for (const placeholder of devPlaceholders) {
    if (data.ENCRYPTION_KEY?.includes(placeholder)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["ENCRYPTION_KEY"],
        message: "ENCRYPTION_KEY contains development placeholder in production",
      });
      break;
    }
  }

  if (
    data.INTERNAL_API_SECRET &&
    devPlaceholders.some((p) => data.INTERNAL_API_SECRET?.includes(p))
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["INTERNAL_API_SECRET"],
      message: "INTERNAL_API_SECRET contains development placeholder in production",
    });
  }

  // 5. LLM API Keys Mock Prefix Rejection
  if (
    data.ANTHROPIC_API_KEY &&
    (data.ANTHROPIC_API_KEY.startsWith("mock_") || data.ANTHROPIC_API_KEY.includes("mock"))
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["ANTHROPIC_API_KEY"],
      message: "ANTHROPIC_API_KEY cannot be a mock key in production",
    });
  }

  if (
    data.OPENAI_API_KEY &&
    (data.OPENAI_API_KEY.startsWith("mock_") || data.OPENAI_API_KEY.includes("mock"))
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["OPENAI_API_KEY"],
      message: "OPENAI_API_KEY cannot be a mock key in production",
    });
  }

  if (
    data.GEMINI_API_KEY &&
    (data.GEMINI_API_KEY.startsWith("mock_") || data.GEMINI_API_KEY.includes("mock"))
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["GEMINI_API_KEY"],
      message: "GEMINI_API_KEY cannot be a mock key in production",
    });
  }

  // 6. GitHub App Private Key Mock Rejection
  if (
    data.GITHUB_APP_PRIVATE_KEY &&
    (data.GITHUB_APP_PRIVATE_KEY.includes("MOCK_DEV_KEY") ||
      data.GITHUB_APP_PRIVATE_KEY.includes("MOCK_STAGING_KEY") ||
      data.GITHUB_APP_PRIVATE_KEY.includes("MOCK_DEV_RSA_PRIVATE_KEY"))
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["GITHUB_APP_PRIVATE_KEY"],
      message: "GITHUB_APP_PRIVATE_KEY cannot contain mock key in production",
    });
  }

  // 7. App URL Localhost Rejection
  if (
    data.NEXT_PUBLIC_APP_URL.includes("localhost") ||
    data.NEXT_PUBLIC_APP_URL.includes("127.0.0.1")
  ) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["NEXT_PUBLIC_APP_URL"],
      message: "NEXT_PUBLIC_APP_URL cannot point to localhost or 127.0.0.1 in production",
    });
  }
});

/**
 * Client-side (public) environment variables schema.
 */
export const clientEnvSchema = z
  .object({
    NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
    NEXT_PUBLIC_API_URL: z.string().url().default("http://localhost:4000"),
    NEXT_PUBLIC_ENVIRONMENT: z
      .enum(["development", "staging", "production"])
      .default("development"),
    NEXT_PUBLIC_GITHUB_APP_SLUG: z.string().optional().default("devorbit-local"),
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: z.string().optional(),
    NEXT_PUBLIC_ANALYTICS_ID: z.string().optional(),
    NEXT_PUBLIC_POSTHOG_KEY: z.string().optional(),
    NEXT_PUBLIC_SENTRY_DSN: z.string().optional(),
    NEXT_PUBLIC_BYPASS_AUTH: z.union([z.string(), z.boolean()]).optional(),
  })
  .superRefine((data, ctx) => {
    const isProduction =
      data.NEXT_PUBLIC_ENVIRONMENT === "production" || process.env.NODE_ENV === "production";

    if (isProduction) {
      if (isTruthy(data.NEXT_PUBLIC_BYPASS_AUTH)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["NEXT_PUBLIC_BYPASS_AUTH"],
          message: "NEXT_PUBLIC_BYPASS_AUTH cannot be enabled in production",
        });
      }

      if (data.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY?.startsWith("pk_test_")) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY"],
          message: "NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY must start with pk_live_ in production",
        });
      }

      if (
        data.NEXT_PUBLIC_APP_URL.includes("localhost") ||
        data.NEXT_PUBLIC_APP_URL.includes("127.0.0.1")
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ["NEXT_PUBLIC_APP_URL"],
          message: "NEXT_PUBLIC_APP_URL cannot point to localhost in production",
        });
      }
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;
export type ClientEnv = z.infer<typeof clientEnvSchema>;

/**
 * Validates and returns parsed environment variables.
 * Enforces fail-fast crash semantics: throws ZodError immediately in production.
 */
export function validateEnv(customEnv?: Record<string, string | undefined>): ServerEnv {
  const envToValidate = customEnv || process.env;
  const isProd =
    envToValidate.NODE_ENV === "production" ||
    process.env.NODE_ENV === "production" ||
    envToValidate.ENVIRONMENT === "production" ||
    process.env.ENVIRONMENT === "production";

  if (isProd) {
    // In production, strictly parse and throw ZodError on any validation failure
    return serverEnvSchema.parse(envToValidate);
  }

  const parsed = serverEnvSchema.safeParse(envToValidate);

  if (!parsed.success) {
    console.error("❌ Environment validation error:");
    console.error(JSON.stringify(parsed.error.format(), null, 2));
  }

  return parsed.success ? parsed.data : (serverEnvSchema.parse({}) as ServerEnv);
}
