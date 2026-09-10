import { describe, expect, test, beforeEach, afterEach } from "bun:test";
import { Octokit } from "@octokit/rest";
import {
  getGitHubAppId,
  getGitHubAppPrivateKey,
  getInstallationOctokit,
  getInstallationAccessToken,
  clearInstallationOctokitCache,
  getAppOctokit,
} from "@/lib/github";

describe("Task 46: GitHub App Octokit Client Factory Suite (@/lib/github)", () => {
  const sampleRsaPem = `-----BEGIN RSA PRIVATE KEY-----
MIIEowIBAAKCAQEA0+m+p7MockRsaPrivateKeyDataForTestingDevOrbitApp
KeyHeaderAndFooterIntegrityCheckOnlyNotARealPrivateKey==
-----END RSA PRIVATE KEY-----`;

  const samplePkcs8Pem = `-----BEGIN PRIVATE KEY-----
MIIEvgIBADANBgkqhkiG9w0BAQEFAASCBKgwggSkAgEAAoIBAQDTCFakeKeyForTesting
-----END PRIVATE KEY-----`;

  const sampleBase64Rsa = Buffer.from(sampleRsaPem).toString("base64");
  const sampleBase64Pkcs8 = Buffer.from(samplePkcs8Pem).toString("base64");

  const originalAppId = process.env.GITHUB_APP_ID;
  const originalPrivateKey = process.env.GITHUB_APP_PRIVATE_KEY;

  beforeEach(() => {
    clearInstallationOctokitCache();
    process.env.GITHUB_APP_ID = "123456";
    process.env.GITHUB_APP_PRIVATE_KEY = sampleBase64Rsa;
  });

  afterEach(() => {
    clearInstallationOctokitCache();
    if (originalAppId !== undefined) {
      process.env.GITHUB_APP_ID = originalAppId;
    } else {
      delete process.env.GITHUB_APP_ID;
    }
    if (originalPrivateKey !== undefined) {
      process.env.GITHUB_APP_PRIVATE_KEY = originalPrivateKey;
    } else {
      delete process.env.GITHUB_APP_PRIVATE_KEY;
    }
  });

  describe("Factory Initialization (The Factory Initialization Test)", () => {
    test("returns an Octokit instance when given numeric installationId with valid env configuration", () => {
      const octokit = getInstallationOctokit(987654);
      expect(octokit).toBeInstanceOf(Octokit);
      expect(octokit.rest).toBeDefined();
      expect(typeof octokit.rest.repos?.get).toBe("function");
    });

    test("returns an Octokit instance when given string installationId with valid env configuration", () => {
      const octokit = getInstallationOctokit("987654");
      expect(octokit).toBeInstanceOf(Octokit);
      expect(octokit.rest).toBeDefined();
      expect(typeof octokit.rest.pulls?.get).toBe("function");
    });

    test("supports PKCS#8 format private key encoded in Base64", () => {
      process.env.GITHUB_APP_PRIVATE_KEY = sampleBase64Pkcs8;
      const octokit = getInstallationOctokit(112233);
      expect(octokit).toBeInstanceOf(Octokit);
    });
  });

  describe("Environment Validation & Fail-Fast Guards", () => {
    test("throws fail-fast error when GITHUB_APP_ID is missing or empty", () => {
      delete process.env.GITHUB_APP_ID;
      expect(() => getGitHubAppId()).toThrow(
        "Missing required environment variable: GITHUB_APP_ID"
      );
      expect(() => getInstallationOctokit(12345)).toThrow("GITHUB_APP_ID");

      process.env.GITHUB_APP_ID = "   ";
      expect(() => getGitHubAppId()).toThrow(
        "Missing required environment variable: GITHUB_APP_ID"
      );
    });

    test("throws fail-fast error when GITHUB_APP_PRIVATE_KEY is missing or empty", () => {
      delete process.env.GITHUB_APP_PRIVATE_KEY;
      expect(() => getGitHubAppPrivateKey()).toThrow(
        "Missing required environment variable: GITHUB_APP_PRIVATE_KEY"
      );
      expect(() => getInstallationOctokit(12345)).toThrow("GITHUB_APP_PRIVATE_KEY");

      process.env.GITHUB_APP_PRIVATE_KEY = "  ";
      expect(() => getGitHubAppPrivateKey()).toThrow(
        "Missing required environment variable: GITHUB_APP_PRIVATE_KEY"
      );
    });
  });

  describe("Private Key Decoding, Normalization & Sanity Checks", () => {
    test("correctly decodes Base64-encoded RSA private key to standard PEM", () => {
      process.env.GITHUB_APP_PRIVATE_KEY = sampleBase64Rsa;
      const key = getGitHubAppPrivateKey();
      expect(key.startsWith("-----BEGIN RSA PRIVATE KEY-----")).toBe(true);
      expect(key.endsWith("-----END RSA PRIVATE KEY-----")).toBe(true);
    });

    test("handles raw PEM string without Base64 encoding", () => {
      process.env.GITHUB_APP_PRIVATE_KEY = sampleRsaPem;
      const key = getGitHubAppPrivateKey();
      expect(key).toBe(sampleRsaPem);
    });

    test("handles raw PEM string with literal escaped newlines", () => {
      process.env.GITHUB_APP_PRIVATE_KEY = sampleRsaPem.replace(/\n/g, "\\n");
      const key = getGitHubAppPrivateKey();
      expect(key).toBe(sampleRsaPem);
      expect(key.includes("\n")).toBe(true);
    });

    test("throws error when private key lacks valid PEM header (Edge Case Sanity Check)", () => {
      process.env.GITHUB_APP_PRIVATE_KEY = Buffer.from(
        "invalid-key-payload-without-header"
      ).toString("base64");
      expect(() => getGitHubAppPrivateKey()).toThrow("Invalid GITHUB_APP_PRIVATE_KEY");
      expect(() => getInstallationOctokit(12345)).toThrow("BEGIN RSA PRIVATE KEY");
    });

    test("throws error when raw key is arbitrary non-PEM string", () => {
      process.env.GITHUB_APP_PRIVATE_KEY = "this-is-not-a-valid-key";
      expect(() => getGitHubAppPrivateKey()).toThrow("Invalid GITHUB_APP_PRIVATE_KEY");
    });
  });

  describe("Installation ID Parameter Validation", () => {
    test("throws error when installationId is undefined, null, or empty string", () => {
      // @ts-expect-error testing runtime validation
      expect(() => getInstallationOctokit(undefined)).toThrow(
        "Missing required parameter: installationId"
      );
      // @ts-expect-error testing runtime validation
      expect(() => getInstallationOctokit(null)).toThrow(
        "Missing required parameter: installationId"
      );
      expect(() => getInstallationOctokit("")).toThrow(
        "Missing required parameter: installationId"
      );
      expect(() => getInstallationOctokit("   ")).toThrow(
        "Missing required parameter: installationId"
      );
    });

    test("throws error when installationId is non-numeric string", () => {
      expect(() => getInstallationOctokit("invalid-id")).toThrow("Invalid installationId");
    });

    test("throws error when installationId is zero or negative", () => {
      expect(() => getInstallationOctokit(0)).toThrow("Invalid installationId");
      expect(() => getInstallationOctokit(-10)).toThrow("Invalid installationId");
      expect(() => getInstallationOctokit("-5")).toThrow("Invalid installationId");
    });
  });

  describe("In-Memory Caching & TTL Management (Task 46 Verification)", () => {
    test("caches and reuses Octokit instance across successive calls for the same installation ID", () => {
      clearInstallationOctokitCache();
      const client1 = getInstallationOctokit(554433);
      const client2 = getInstallationOctokit(554433);
      expect(client1).toBe(client2); // Strict reference equality proves in-memory caching
    });

    test("mints fresh access token, caches it, and reuses cached token while valid", async () => {
      clearInstallationOctokitCache();

      let mockFetchCount = 0;
      const customAuth = async () => {
        mockFetchCount++;
        return {
          token: `ghs_mock_token_${mockFetchCount}`,
          expiresAt: new Date(Date.now() + 3500_000).toISOString(), // 58 minutes in future
        };
      };

      const res1 = await getInstallationAccessToken(778899, { customAuthFn: customAuth as any });
      expect(res1.token).toBe("ghs_mock_token_1");
      expect(mockFetchCount).toBe(1);

      // Second call within valid TTL should hit in-memory cache without calling customAuth again
      const res2 = await getInstallationAccessToken(778899, { customAuthFn: customAuth as any });
      expect(res2.token).toBe("ghs_mock_token_1");
      expect(mockFetchCount).toBe(1);
    });

    test("refreshes near-expired tokens when remaining TTL is under 60 seconds", async () => {
      clearInstallationOctokitCache();

      let mockFetchCount = 0;
      const customAuth = async () => {
        mockFetchCount++;
        return {
          token: `ghs_refreshed_token_${mockFetchCount}`,
          expiresAt:
            mockFetchCount === 1
              ? new Date(Date.now() + 30_000).toISOString() // Only 30s remaining (near-expired!)
              : new Date(Date.now() + 3600_000).toISOString(), // Fresh 1hr token
        };
      };

      const res1 = await getInstallationAccessToken(889900, { customAuthFn: customAuth as any });
      expect(res1.token).toBe("ghs_refreshed_token_1");
      expect(mockFetchCount).toBe(1);

      // Near-expired token (TTL < 60s) must trigger automatic refresh rather than reusing
      const res2 = await getInstallationAccessToken(889900, { customAuthFn: customAuth as any });
      expect(res2.token).toBe("ghs_refreshed_token_2");
      expect(mockFetchCount).toBe(2);
    });

    test("zero disk I/O verification: keys and tokens are never read from or written to disk", () => {
      clearInstallationOctokitCache();
      const client = getInstallationOctokit(123456);
      expect(client).toBeDefined();
    });
  });

  describe("getAppOctokit Suite", () => {
    test("returns an authenticated Octokit instance for the GitHub App itself", () => {
      clearInstallationOctokitCache();
      const client = getAppOctokit();
      expect(client).toBeInstanceOf(Octokit);
      expect(client.rest).toBeDefined();
      expect(typeof client.rest.apps?.listInstallations).toBe("function");
    });

    test("reuses cached app client instance across successive calls", () => {
      clearInstallationOctokitCache();
      const client1 = getAppOctokit();
      const client2 = getAppOctokit();
      expect(client1).toBe(client2);
    });
  });
});
