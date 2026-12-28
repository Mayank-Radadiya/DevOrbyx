/**
 * DevOrbyx Universal Secrets Management Client.
 * Supports HashiCorp Vault KV-v2 REST API, Doppler environment injection, and local fallbacks.
 */

export interface SecretCacheEntry<T = Record<string, string>> {
  data: T;
  expiresAt: number;
}

export interface SecretsClientConfig {
  vaultAddr?: string;
  vaultToken?: string;
  defaultPath?: string;
  cacheTtlMs?: number;
  dopplerToken?: string;
}

export class VaultSecretsClient {
  private vaultAddr: string;
  private vaultToken: string | undefined;
  private defaultPath: string;
  private cacheTtlMs: number;
  private cache: Map<string, SecretCacheEntry<Record<string, unknown>>> = new Map();

  constructor(config?: SecretsClientConfig) {
    this.vaultAddr = config?.vaultAddr || process.env.VAULT_ADDR || "http://127.0.0.1:8200";
    this.vaultToken = config?.vaultToken?.trim() || process.env.VAULT_TOKEN?.trim();
    this.defaultPath = config?.defaultPath || process.env.VAULT_PATH || "devorbyx/dev";
    this.cacheTtlMs = config?.cacheTtlMs ?? 5 * 60 * 1000; // 5 minute default TTL
  }

  /**
   * Safe masking utility to prevent accidental logging of sensitive credentials.
   * e.g., "sk-ant-api03-123456789" -> "sk-ant-***6789"
   */
  public static maskSecret(secret?: string | null): string {
    if (!secret || secret.length === 0) return "[EMPTY]";
    if (secret.length <= 8) return "********";
    const prefix = secret.slice(0, 6);
    const suffix = secret.slice(-4);
    return `${prefix}***${suffix}`;
  }

  /**
   * Decodes and normalizes a GitHub App RSA private key.
   * Handles:
   * 1. Base64-encoded PEM strings (recommended for .env / Doppler / Vault).
   * 2. Raw PEM strings with literal '\n' escape characters.
   * 3. Already formatted multiline PEM strings.
   */
  public static formatPrivateKey(rawOrBase64?: string | null): string | undefined {
    return formatPrivateKey(rawOrBase64);
  }

  /**
   * Healthcheck method to verify Vault connectivity.
   */
  public async checkHealth(): Promise<{
    ok: boolean;
    latencyMs: number;
    error?: string;
    provider: string;
  }> {
    if (!this.vaultToken) {
      return {
        ok: false,
        latencyMs: 0,
        error: "VAULT_TOKEN is not configured",
        provider: "hashicorp-vault",
      };
    }

    const start = Date.now();
    try {
      const res = await fetch(`${this.vaultAddr}/v1/sys/health`, {
        method: "GET",
        headers: { "X-Vault-Token": this.vaultToken },
        signal: AbortSignal.timeout(3000),
      });

      const latencyMs = Date.now() - start;
      // Vault returns 200 (active), 429 (standby), 472 (dr replica), 473 (performance replica)
      const isHealthy = [200, 429, 472, 473].includes(res.status);

      return {
        ok: isHealthy,
        latencyMs,
        provider: "hashicorp-vault",
        error: isHealthy ? undefined : `HTTP ${res.status}: ${res.statusText}`,
      };
    } catch (err: unknown) {
      const errorMessage = err instanceof Error ? err.message : "Vault unreachable";
      return {
        ok: false,
        latencyMs: Date.now() - start,
        provider: "hashicorp-vault",
        error: errorMessage,
      };
    }
  }

  /**
   * Fetch all key-value secrets from a KV-v2 path in Vault.
   * Automatically caches results for cacheTtlMs.
   */
  public async getSecretPath<T extends Record<string, unknown> = Record<string, string>>(
    path: string,
    options?: { bypassCache?: boolean }
  ): Promise<T> {
    const cleanPath = path.replace(/^secret\/(data\/)?/, "");
    const cacheKey = `kv:${cleanPath}`;

    if (!options?.bypassCache) {
      const cached = this.cache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.data as T;
      }
    }

    if (!this.vaultToken) return {} as T;

    try {
      const res = await fetch(`${this.vaultAddr}/v1/secret/data/${cleanPath}`, {
        method: "GET",
        headers: {
          "X-Vault-Token": this.vaultToken,
          "Content-Type": "application/json",
        },
        signal: AbortSignal.timeout(4000),
      });

      if (!res.ok) {
        if (res.status === 404) {
          console.warn(`[Vault] Secret path 'secret/data/${cleanPath}' not found.`);
          return {} as T;
        }
        throw new Error(`Vault API error HTTP ${res.status}: ${res.statusText}`);
      }

      const json = await res.json();
      const secrets = (json?.data?.data ?? {}) as T;

      this.cache.set(cacheKey, {
        data: secrets,
        expiresAt: Date.now() + this.cacheTtlMs,
      });

      return secrets;
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(
        `[Vault] Failed to fetch secrets from path '${cleanPath}': ${message}. Falling back to process.env.`
      );
      return {} as T;
    }
  }

  /**
   * Fetch a single secret key. Checks Vault first, then falls back to process.env.
   */
  public async getSecret(key: string, path?: string): Promise<string | undefined> {
    const targetPath = path || this.defaultPath;
    const secrets = await this.getSecretPath(targetPath);

    if (secrets[key] !== undefined && secrets[key] !== null) {
      return String(secrets[key]);
    }

    // Fallback to process.env
    return process.env[key];
  }

  /**
   * Fetch environment secrets for dev, staging, or prod.
   */
  public async getEnvironmentSecrets(
    env?: "dev" | "staging" | "prod"
  ): Promise<Record<string, string>> {
    const targetEnv = env || (process.env.ENVIRONMENT as "dev" | "staging" | "prod") || "dev";
    return this.getSecretPath<Record<string, string>>(`devorbyx/${targetEnv}`);
  }

  /**
   * Fetch multi-tenant BYOK (Bring Your Own Key) secret (Task 30).
   */
  public async getByokSecret(orgId: string, provider: string): Promise<Record<string, string>> {
    return this.getSecretPath<Record<string, string>>(`devorbyx/byok/${orgId}/${provider}`);
  }

  /**
   * Fetch GitHub App secrets (Task 41 / GitHub App Registration).
   */
  public async getGitHubAppSecrets(): Promise<{
    app_id?: string;
    client_id?: string;
    client_secret?: string;
    webhook_secret?: string;
    private_key?: string;
  }> {
    const vaultData = await this.getSecretPath<{
      app_id?: string;
      client_id?: string;
      client_secret?: string;
      webhook_secret?: string;
      private_key?: string;
    }>("devorbyx/github-app");

    if (vaultData && Object.keys(vaultData).length > 0) {
      return {
        ...vaultData,
        private_key: formatPrivateKey(vaultData.private_key),
      };
    }

    return {
      app_id: process.env.GITHUB_APP_ID,
      client_id: process.env.GITHUB_CLIENT_ID,
      client_secret: process.env.GITHUB_CLIENT_SECRET,
      webhook_secret: process.env.GITHUB_APP_WEBHOOK_SECRET || process.env.GITHUB_WEBHOOK_SECRET,
      private_key: formatPrivateKey(process.env.GITHUB_APP_PRIVATE_KEY),
    };
  }

  /**
   * Clears the in-memory cache.
   */
  public clearCache(): void {
    this.cache.clear();
  }
}

/**
 * Decodes and normalizes a GitHub App RSA private key.
 * Handles:
 * 1. Base64-encoded PEM strings (recommended for .env / Doppler / Vault).
 * 2. Raw PEM strings with literal '\n' escape characters.
 * 3. Already formatted multiline PEM strings.
 */
export function formatPrivateKey(rawOrBase64?: string | null): string | undefined {
  if (!rawOrBase64 || rawOrBase64.trim().length === 0) {
    return undefined;
  }

  const trimmed = rawOrBase64.trim();

  // If already a PEM string with BEGIN header
  if (trimmed.includes("-----BEGIN")) {
    return trimmed.replace(/\\n/g, "\n");
  }

  // Try base64 decoding
  try {
    const decoded = Buffer.from(trimmed, "base64").toString("utf-8");
    if (decoded.includes("-----BEGIN")) {
      return decoded.replace(/\\n/g, "\n");
    }
  } catch {
    // If decoding fails, return trimmed string
  }

  return trimmed;
}

// Global default singleton instance
export const secretsClient = new VaultSecretsClient();
