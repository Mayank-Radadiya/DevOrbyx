import { describe, expect, test } from "bun:test";
import { readFileSync, existsSync } from "fs";
import { resolve } from "path";
import { serverEnvSchema } from "@devorbyx/configs/env";
import { formatPrivateKey, VaultSecretsClient } from "@devorbyx/configs/secrets";

describe("GitHub App Setup & Configuration Verification Suite", () => {
  const samplePem = `-----BEGIN RSA PRIVATE KEY-----
MIIEowIBAAKCAQEA0+m+p7MockRsaPrivateKeyDataForTestingDevOrbitApp
KeyHeaderAndFooterIntegrityCheckOnlyNotARealPrivateKey==
-----END RSA PRIVATE KEY-----`;

  const sampleBase64 = Buffer.from(samplePem).toString("base64");

  describe("RSA Private Key Parsing & Base64 Decoding Pipeline", () => {
    test("successfully decodes Base64-encoded RSA private key to standard PEM", () => {
      const decoded = formatPrivateKey(sampleBase64);
      expect(decoded).toBeDefined();
      expect(decoded?.startsWith("-----BEGIN RSA PRIVATE KEY-----")).toBe(true);
      expect(decoded?.endsWith("-----END RSA PRIVATE KEY-----")).toBe(true);
    });

    test("handles already-decoded PEM strings with escaped newlines", () => {
      const escapedPem = samplePem.replace(/\n/g, "\\n");
      const formatted = formatPrivateKey(escapedPem);
      expect(formatted).toBe(samplePem);
      expect(formatted?.includes("\n")).toBe(true);
    });

    test("handles raw multiline PEM strings without modification", () => {
      const formatted = formatPrivateKey(samplePem);
      expect(formatted).toBe(samplePem);
    });

    test("returns undefined safely for empty, null, or whitespace-only inputs", () => {
      expect(formatPrivateKey(null)).toBeUndefined();
      expect(formatPrivateKey("")).toBeUndefined();
      expect(formatPrivateKey("   ")).toBeUndefined();
      expect(formatPrivateKey(undefined)).toBeUndefined();
    });

    test("VaultSecretsClient static formatPrivateKey delegates properly", () => {
      const decoded = VaultSecretsClient.formatPrivateKey(sampleBase64);
      expect(decoded?.startsWith("-----BEGIN RSA PRIVATE KEY-----")).toBe(true);
    });

    test("getGitHubAppSecrets returns parsed private_key and webhook_secret from env fallbacks", async () => {
      const prevAppId = process.env.GITHUB_APP_ID;
      const prevSecret = process.env.GITHUB_APP_WEBHOOK_SECRET;
      const prevKey = process.env.GITHUB_APP_PRIVATE_KEY;

      process.env.GITHUB_APP_ID = "998877";
      process.env.GITHUB_APP_WEBHOOK_SECRET = "mock_webhook_secret_12345";
      process.env.GITHUB_APP_PRIVATE_KEY = sampleBase64;

      const client = new VaultSecretsClient({
        vaultAddr: "http://127.0.0.1:59999", // Unreachable port to force fallback
      });

      const creds = await client.getGitHubAppSecrets();
      expect(creds.app_id).toBe("998877");
      expect(creds.webhook_secret).toBe("mock_webhook_secret_12345");
      expect(creds.private_key?.startsWith("-----BEGIN RSA PRIVATE KEY-----")).toBe(true);

      // Restore
      process.env.GITHUB_APP_ID = prevAppId;
      process.env.GITHUB_APP_WEBHOOK_SECRET = prevSecret;
      process.env.GITHUB_APP_PRIVATE_KEY = prevKey;
    });
  });

  describe("Environment Variables Schema Validation", () => {
    test("validates serverEnvSchema with all GitHub App configuration fields", () => {
      const validConfig = {
        GITHUB_APP_ID: "123456",
        GITHUB_APP_WEBHOOK_SECRET: "whsec_test123456789",
        GITHUB_APP_PRIVATE_KEY: sampleBase64,
        GITHUB_WEBHOOK_SECRET: "whsec_legacy_compat",
        GITHUB_CLIENT_ID: "Iv1.abcdef",
        GITHUB_CLIENT_SECRET: "secret12345",
      };

      const parsed = serverEnvSchema.parse(validConfig);
      expect(parsed.GITHUB_APP_ID).toBe("123456");
      expect(parsed.GITHUB_APP_WEBHOOK_SECRET).toBe("whsec_test123456789");
      expect(parsed.GITHUB_APP_PRIVATE_KEY).toBe(sampleBase64);
      expect(parsed.GITHUB_WEBHOOK_SECRET).toBe("whsec_legacy_compat");
    });
  });

  describe(".gitignore Security Rule Verification", () => {
    test("root .gitignore explicitly blocks *.pem files", () => {
      const gitignorePath = existsSync(resolve(process.cwd(), ".gitignore"))
        ? resolve(process.cwd(), ".gitignore")
        : resolve(__dirname, "../../../.gitignore");
      expect(existsSync(gitignorePath)).toBe(true);

      const content = readFileSync(gitignorePath, "utf-8");
      const lines = content.split("\n").map((l) => l.trim());
      expect(lines.includes("*.pem")).toBe(true);
    });
  });

  describe("Documentation Integrity (docs/github-app-setup.md)", () => {
    const docPath = existsSync(resolve(process.cwd(), "docs/github-app-setup.md"))
      ? resolve(process.cwd(), "docs/github-app-setup.md")
      : resolve(__dirname, "../../../docs/github-app-setup.md");

    test("docs/github-app-setup.md file exists", () => {
      expect(existsSync(docPath)).toBe(true);
    });

    test("documents exact required webhook placeholder URL", () => {
      const doc = readFileSync(docPath, "utf-8");
      expect(doc.includes("https://example.com/api/github/webhooks")).toBe(true);
    });

    test("documents mandatory least-privilege repository permissions", () => {
      const doc = readFileSync(docPath, "utf-8");
      expect(doc).toContain("Contents");
      expect(doc).toContain("Read and write");
      expect(doc).toContain("Issues");
      expect(doc).toContain("Pull requests");
      expect(doc).toContain("Metadata");
      expect(doc).toContain("Read-only");
      expect(doc).toContain("Least Privilege");
    });

    test("documents exact required event subscriptions", () => {
      const doc = readFileSync(docPath, "utf-8");
      expect(doc).toContain("Push");
      expect(doc).toContain("Issues");
      expect(doc).toContain("Pull request");
      expect(doc).toContain("Pull request review comment");
      expect(doc).toContain("Issue comment");
      expect(doc).toContain("Installation");
    });

    test("documents Base64 PEM encoding commands and env configuration", () => {
      const doc = readFileSync(docPath, "utf-8");
      expect(doc).toContain("GITHUB_APP_ID");
      expect(doc).toContain("GITHUB_APP_WEBHOOK_SECRET");
      expect(doc).toContain("GITHUB_APP_PRIVATE_KEY");
      expect(doc).toContain("base64");
    });
  });
});
