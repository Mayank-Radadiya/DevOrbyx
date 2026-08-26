import { NextResponse, type NextRequest } from "next/server";
import { secrets, maskSecret } from "@/lib/secrets";
import { getServerEnv } from "@/lib/env";
import { verifyInternalApiSecret } from "@/lib/internal-auth";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!verifyInternalApiSecret(req)) {
    return NextResponse.json(
      { error: "Unauthorized: Missing or invalid X-Internal-Secret header" },
      { status: 401 }
    );
  }

  const env = getServerEnv();
  const vaultHealth = await secrets.checkHealth();

  // Try to resolve dev secrets from Vault or env
  const devDbUrl = (await secrets.getSecret("DATABASE_URL")) || env.DATABASE_URL;
  const devRedisUrl = (await secrets.getSecret("REDIS_URL")) || env.REDIS_URL;
  const authSecret = (await secrets.getSecret("AUTH_SECRET")) || env.AUTH_SECRET;
  const anthropicKey = (await secrets.getSecret("ANTHROPIC_API_KEY")) || env.ANTHROPIC_API_KEY;
  const openaiKey = (await secrets.getSecret("OPENAI_API_KEY")) || env.OPENAI_API_KEY;

  return NextResponse.json({
    status: vaultHealth.ok ? "ok" : "healthy_fallback",
    environment: env.ENVIRONMENT,
    vault: {
      connected: vaultHealth.ok,
      latencyMs: vaultHealth.latencyMs,
      error: vaultHealth.error,
    },
    resolvedSecrets: {
      DATABASE_URL: maskSecret(devDbUrl),
      REDIS_URL: maskSecret(devRedisUrl),
      AUTH_SECRET: maskSecret(authSecret),
      ANTHROPIC_API_KEY: anthropicKey ? maskSecret(anthropicKey) : "not_configured",
      OPENAI_API_KEY: openaiKey ? maskSecret(openaiKey) : "not_configured",
      GITHUB_APP_ID: env.GITHUB_APP_ID ? "[CONFIGURED]" : "[UNSET]",
    },
  });
}
