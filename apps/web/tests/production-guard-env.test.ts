import { describe, it, expect, beforeEach, afterEach } from "bun:test";
import { ZodError } from "zod";
import { serverEnvSchema, clientEnvSchema, validateEnv } from "../env";

describe("Task 185: Production Guard & Environment Validation (/apps/web/env.ts)", () => {
  const originalEnv = { ...process.env };

  const validProductionEnv = {
    NODE_ENV: "production",
    ENVIRONMENT: "production",
    DATABASE_URL:
      "postgresql://devorbyx_admin:SuperSecretPass123!@db.prd.devorbit.internal:5432/devorbyx_prd",
    REDIS_URL: "rediss://default:SecureRedisPass123!@redis.prd.devorbit.internal:6379",
    TEMPORAL_ADDRESS: "devorbit-prod.tmprl.cloud:7233",
    AUTH_SECRET: "e7b8c3d9a1f420658b90123456789abcdef0123456789abcdef0123456789abc",
    JWT_SECRET: "f1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6b7c8d9e0f1a2",
    ENCRYPTION_KEY: "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
    INTERNAL_API_SECRET: "9a8b7c6d5e4f3a2b1c0d9e8f7a6b5c4d3e2f1a0b9c8d7e6f5a4b3c2d1e0f9a8b",
    NEXT_PUBLIC_APP_URL: "https://app.devorbit.io",
    NEXT_PUBLIC_API_URL: "https://api.devorbit.io",
    STRIPE_SECRET_KEY: "sk_live_51M0MockStripeLiveSecretKeyStrictFormatForProdOnly12345",
    NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_live_51M0MockStripeLivePubKeyStrictFormatForProd12345",
    ANTHROPIC_API_KEY: "sk-ant-api03-live-master-key-devorbit-prod-1234567890",
    OPENAI_API_KEY: "sk-proj-live-master-key-devorbit-prod-1234567890",
  };

  beforeEach(() => {
    process.env = { ...originalEnv };
  });

  afterEach(() => {
    process.env = { ...originalEnv };
  });

  function setNodeEnv(val: string) {
    (process.env as Record<string, string | undefined>).NODE_ENV = val;
  }

  it("never supplies an internal secret for development", () => {
    setNodeEnv("test");
    expect(serverEnvSchema.parse({ NODE_ENV: "test" }).INTERNAL_API_SECRET).toBeUndefined();
  });

  it.each([undefined, "", " ".repeat(32)])(
    "requires a production internal secret (%j)",
    (secret) => {
      setNodeEnv("production");
      const result = serverEnvSchema.safeParse({
        ...validProductionEnv,
        INTERNAL_API_SECRET: secret,
      });
      expect(result.success).toBe(false);
      if (!result.success) {
        expect(result.error.issues.some((issue) => issue.path[0] === "INTERNAL_API_SECRET")).toBe(
          true
        );
      }
    }
  );

  it.each([
    "AUTH_SECRET",
    "BETTER_AUTH_SECRET",
    "JWT_SECRET",
    "ENCRYPTION_KEY",
    "VAULT_TOKEN",
  ] as const)("never supplies a built-in value for %s", (name) => {
    setNodeEnv("test");
    expect(serverEnvSchema.parse({ NODE_ENV: "test" })[name]).toBeUndefined();
  });

  describe("The Production Guard Test: Stripe Test-Mode Key Rejection", () => {
    it("throws a ZodError specifically rejecting sk_test_ prefix when NODE_ENV is production", () => {
      setNodeEnv("production");

      const badEnv = {
        ...validProductionEnv,
        STRIPE_SECRET_KEY: "sk_test_51MockStripeSecretKeyThatMustBeRejectedInProduction",
      };

      expect(() => serverEnvSchema.parse(badEnv)).toThrow(ZodError);

      try {
        serverEnvSchema.parse(badEnv);
        expect.unreachable("Expected serverEnvSchema.parse to throw a ZodError");
      } catch (err) {
        expect(err).toBeInstanceOf(ZodError);
        const zodError = err as ZodError;
        const stripeError = zodError.issues.find((issue) =>
          issue.path.includes("STRIPE_SECRET_KEY")
        );
        expect(stripeError).toBeDefined();
        expect(stripeError?.message).toContain("sk_live_");
        expect(stripeError?.message).toContain("sk_test_");
      }
    });

    it("throws a ZodError when NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY uses pk_test_ in production", () => {
      setNodeEnv("production");

      const badEnv = {
        ...validProductionEnv,
        NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY: "pk_test_51MockPublishableKeyInProduction",
      };

      expect(() => serverEnvSchema.parse(badEnv)).toThrow(ZodError);

      try {
        serverEnvSchema.parse(badEnv);
      } catch (err) {
        const zodError = err as ZodError;
        const pubKeyError = zodError.issues.find((issue) =>
          issue.path.includes("NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY")
        );
        expect(pubKeyError).toBeDefined();
        expect(pubKeyError?.message).toContain("pk_live_");
      }
    });
  });

  describe("Development Bypass Flags Stripping & Rejection", () => {
    it("rejects NEXT_PUBLIC_BYPASS_AUTH in production", () => {
      const badEnv = {
        ...validProductionEnv,
        NEXT_PUBLIC_BYPASS_AUTH: "true",
      };

      expect(() => serverEnvSchema.parse(badEnv)).toThrow(ZodError);

      try {
        serverEnvSchema.parse(badEnv);
      } catch (err) {
        const zodError = err as ZodError;
        const issue = zodError.issues.find((i) => i.path.includes("NEXT_PUBLIC_BYPASS_AUTH"));
        expect(issue).toBeDefined();
        expect(issue?.message).toContain("NEXT_PUBLIC_BYPASS_AUTH cannot be enabled in production");
      }

      expect(() =>
        clientEnvSchema.parse({
          NEXT_PUBLIC_APP_URL: "https://app.devorbit.io",
          NEXT_PUBLIC_API_URL: "https://api.devorbit.io",
          NEXT_PUBLIC_ENVIRONMENT: "production",
          NEXT_PUBLIC_BYPASS_AUTH: "true",
        })
      ).toThrow(ZodError);
    });

    it("rejects MOCK_LLM_RESPONSES in production", () => {
      const badEnv = {
        ...validProductionEnv,
        MOCK_LLM_RESPONSES: "true",
      };

      expect(() => serverEnvSchema.parse(badEnv)).toThrow(ZodError);

      try {
        serverEnvSchema.parse(badEnv);
      } catch (err) {
        const zodError = err as ZodError;
        const issue = zodError.issues.find((i) => i.path.includes("MOCK_LLM_RESPONSES"));
        expect(issue).toBeDefined();
        expect(issue?.message).toContain("MOCK_LLM_RESPONSES cannot be enabled in production");
      }
    });

    it("rejects BYPASS_AUTH in production", () => {
      const badEnv = {
        ...validProductionEnv,
        BYPASS_AUTH: "true",
      };

      expect(() => serverEnvSchema.parse(badEnv)).toThrow(ZodError);
    });
  });

  describe("Infrastructure Localhost Rejection in Production", () => {
    it("rejects localhost DATABASE_URL in production", () => {
      const badEnv = {
        ...validProductionEnv,
        DATABASE_URL: "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx",
      };

      expect(() => serverEnvSchema.parse(badEnv)).toThrow(ZodError);
    });

    it("rejects localhost REDIS_URL in production", () => {
      const badEnv = {
        ...validProductionEnv,
        REDIS_URL: "redis://127.0.0.1:6379",
      };

      expect(() => serverEnvSchema.parse(badEnv)).toThrow(ZodError);
    });

    it("rejects localhost TEMPORAL_ADDRESS in production", () => {
      const badEnv = {
        ...validProductionEnv,
        TEMPORAL_ADDRESS: "localhost:7233",
      };

      expect(() => serverEnvSchema.parse(badEnv)).toThrow(ZodError);
    });

    it("rejects localhost NEXT_PUBLIC_APP_URL in production", () => {
      const badEnv = {
        ...validProductionEnv,
        NEXT_PUBLIC_APP_URL: "http://localhost:3000",
      };

      expect(() => serverEnvSchema.parse(badEnv)).toThrow(ZodError);
    });
  });

  describe("Development Placeholder Secrets & Mock Keys Rejection", () => {
    it("rejects default dev placeholders in AUTH_SECRET, JWT_SECRET, and ENCRYPTION_KEY", () => {
      const badEnv = {
        ...validProductionEnv,
        AUTH_SECRET: "devorbyx_dev_auth_secret_32chars_long_key!!",
      };

      expect(() => serverEnvSchema.parse(badEnv)).toThrow(ZodError);
    });

    it("rejects mock Anthropic, OpenAI, or Gemini keys in production", () => {
      const badEnv = {
        ...validProductionEnv,
        ANTHROPIC_API_KEY: "mock_anthropic_dev_key_sk_ant_12345",
      };

      expect(() => serverEnvSchema.parse(badEnv)).toThrow(ZodError);
    });

    it("rejects mock GitHub App private keys in production", () => {
      const badEnv = {
        ...validProductionEnv,
        GITHUB_APP_PRIVATE_KEY:
          "-----BEGIN RSA PRIVATE KEY-----\nMOCK_DEV_KEY\n-----END RSA PRIVATE KEY-----",
      };

      expect(() => serverEnvSchema.parse(badEnv)).toThrow(ZodError);
    });
  });

  describe("Clean Production Validation & Optional Integrations", () => {
    it("successfully validates when all production variables meet strict live criteria", () => {
      const parsed = serverEnvSchema.parse(validProductionEnv);
      expect(parsed.NODE_ENV).toBe("production");
      expect(parsed.STRIPE_SECRET_KEY).toBe(validProductionEnv.STRIPE_SECRET_KEY);
      expect(parsed.DATABASE_URL).toBe(validProductionEnv.DATABASE_URL);
    });

    it("allows optional integrations like NEXT_PUBLIC_ANALYTICS_ID to be omitted without failing", () => {
      const envWithoutAnalytics = { ...validProductionEnv };
      delete (envWithoutAnalytics as any).NEXT_PUBLIC_ANALYTICS_ID;
      delete (envWithoutAnalytics as any).SENTRY_DSN;
      delete (envWithoutAnalytics as any).SLACK_CLIENT_ID;

      const parsed = serverEnvSchema.parse(envWithoutAnalytics);
      expect(parsed.NEXT_PUBLIC_ANALYTICS_ID).toBeUndefined();
      expect(parsed.SENTRY_DSN).toBeUndefined();
    });

    it("validateEnv() throws immediately when called in production mode with invalid config", () => {
      setNodeEnv("production");
      const badEnv = {
        NODE_ENV: "production",
        STRIPE_SECRET_KEY: "sk_test_bad_key_in_prod",
      };

      expect(() => validateEnv(badEnv)).toThrow();
    });
  });
});
