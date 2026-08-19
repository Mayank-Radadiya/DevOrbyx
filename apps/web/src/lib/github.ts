import crypto from "node:crypto";
import { Octokit } from "@octokit/rest";
import { createAppAuth } from "@octokit/auth-app";

/**
 * Validates and retrieves the GitHub App ID from the environment.
 * Throws a clear, fail-fast error if missing.
 */
export function getGitHubAppId(): string {
  const appId = process.env.GITHUB_APP_ID?.trim();
  if (!appId) {
    throw new Error(
      "Missing required environment variable: GITHUB_APP_ID. Ensure the GitHub App ID is configured."
    );
  }
  return appId;
}

/**
 * Safely loads and decodes the GitHub App private key from environment variables.
 * Decodes Base64-encoded private keys, handles escaped newlines, and performs
 * fail-fast sanity verification on the PEM header to prevent runtime auth failures.
 *
 * Zero Disk I/O: The private key is processed strictly in-memory from process.env.
 */
export function getGitHubAppPrivateKey(): string {
  const rawKey = process.env.GITHUB_APP_PRIVATE_KEY?.trim();
  if (!rawKey) {
    throw new Error(
      "Missing required environment variable: GITHUB_APP_PRIVATE_KEY. Ensure the GitHub App private key is configured."
    );
  }

  let privateKey: string;
  if (rawKey.includes("-----BEGIN")) {
    privateKey = rawKey.replace(/\\n/g, "\n");
  } else {
    try {
      const decoded = Buffer.from(rawKey, "base64").toString("utf-8");
      privateKey = decoded.includes("-----BEGIN") ? decoded.replace(/\\n/g, "\n") : rawKey;
    } catch {
      privateKey = rawKey;
    }
  }

  // Key Formatting Sanity Check: Catch misconfigurations before API calls
  if (!privateKey.includes("BEGIN RSA PRIVATE KEY") && !privateKey.includes("BEGIN PRIVATE KEY")) {
    throw new Error(
      "Invalid GITHUB_APP_PRIVATE_KEY: Decoded private key must contain 'BEGIN RSA PRIVATE KEY' or 'BEGIN PRIVATE KEY' header. Ensure the key is valid and properly Base64 encoded."
    );
  }

  return privateKey;
}

/**
 * Dynamically generates an authenticated Octokit client instance scoped strictly
 * to a specific GitHub App installation ID.
 *
 * Ephemeral Scope & Least Privilege:
 * - Scoped strictly to the provided installationId.
 * - Uses native @octokit/auth-app createAppAuth strategy with automatic in-memory token caching and TTL management.
 * - Zero disk I/O; private key is passed directly in memory.
 *
 * @param installationId - The target GitHub App installation ID (numeric or string)
 * @returns An authenticated Octokit instance
 */
export function getInstallationOctokit(installationId: string | number): Octokit {
  const appId = getGitHubAppId();
  const privateKey = getGitHubAppPrivateKey();

  if (
    installationId === undefined ||
    installationId === null ||
    String(installationId).trim() === ""
  ) {
    throw new Error("Missing required parameter: installationId");
  }

  const numericInstallationId =
    typeof installationId === "string" ? parseInt(installationId, 10) : installationId;

  if (Number.isNaN(numericInstallationId) || numericInstallationId <= 0) {
    throw new Error(
      `Invalid installationId: "${installationId}". Installation ID must be a positive integer.`
    );
  }

  return new Octokit({
    authStrategy: createAppAuth,
    auth: {
      appId,
      privateKey,
      installationId: numericInstallationId,
    },
  });
}

/**
 * Safely loads the GitHub App Webhook Secret from environment variables.
 * Throws a clear, fail-fast error if missing.
 */
export function getGitHubWebhookSecret(): string {
  const secret = process.env.GITHUB_APP_WEBHOOK_SECRET?.trim();
  if (!secret) {
    throw new Error(
      "Missing required environment variable: GITHUB_APP_WEBHOOK_SECRET. Ensure the webhook secret is configured."
    );
  }
  return secret;
}

/**
 * Validates an incoming GitHub webhook cryptographic signature (HMAC-SHA256).
 *
 * Security:
 * - Uses constant-time comparison via crypto.timingSafeEqual to eliminate timing attack vectors.
 * - Requires exact raw request body text (avoiding JSON serialization differences).
 * - Handles malformed or absent signatures safely by returning false without throwing unhandled exceptions.
 *
 * @param rawBody - Raw UTF-8 payload received from GitHub
 * @param signatureHeader - The `x-hub-signature-256` header (format: `sha256=<hex_digest>`)
 * @param secret - Webhook secret key configured in the GitHub App
 * @returns boolean indicating whether the signature is cryptographically valid
 */
export function verifyGitHubWebhookSignature(
  rawBody: string,
  signatureHeader: string | null | undefined,
  secret: string
): boolean {
  if (!signatureHeader || !secret) {
    return false;
  }

  const [algorithm, signatureHex] = signatureHeader.split("=");
  if (algorithm !== "sha256" || !signatureHex) {
    return false;
  }

  try {
    const hmac = crypto.createHmac("sha256", secret);
    hmac.update(rawBody, "utf-8");
    const expectedHex = hmac.digest("hex");

    const signatureBuffer = Buffer.from(signatureHex, "utf-8");
    const expectedBuffer = Buffer.from(expectedHex, "utf-8");

    if (signatureBuffer.length !== expectedBuffer.length) {
      return false;
    }

    return crypto.timingSafeEqual(signatureBuffer, expectedBuffer);
  } catch {
    return false;
  }
}
