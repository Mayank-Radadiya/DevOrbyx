import { secretsClient, VaultSecretsClient } from "@devorbyx/configs/secrets";

/**
 * Server-only secrets manager for DevOrbyx Next.js application.
 * Resolves credentials from Vault KV-v2, Doppler environment injection, or local overrides.
 */
export const secrets = secretsClient;
export const maskSecret = VaultSecretsClient.maskSecret;

/**
 * Resolve tenant BYOK (Bring Your Own Key) for LLM orchestration (Task 30).
 */
export async function getTenantByok(
  orgId: string,
  provider: "anthropic" | "openai" | "google" | "custom"
) {
  return secretsClient.getByokSecret(orgId, provider);
}

/**
 * Resolve GitHub App credentials (Task 41).
 */
export async function getGitHubAppCredentials() {
  return secretsClient.getGitHubAppSecrets();
}
