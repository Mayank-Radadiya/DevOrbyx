import { secretsClient, VaultSecretsClient } from "@devorbyx/configs/secrets";

/**
 * Server-only secrets manager for DevOrbyx Next.js application.
 * Resolves credentials from Vault KV-v2, Doppler environment injection, or local overrides.
 */
export const secrets = secretsClient;
export const maskSecret = VaultSecretsClient.maskSecret;
