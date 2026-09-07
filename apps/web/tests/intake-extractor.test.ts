import { describe, expect, it, beforeEach, afterEach } from "bun:test";
import { extractIntakeContext } from "../src/lib/intake/extractor";

describe("Task 179: LLM Context Extraction Parser (extractIntakeContext)", () => {
  const mockOrgId = "11111111-1111-1111-1111-111111111111";
  const mockUserId = "22222222-2222-2222-2222-222222222222";
  const mockRepoId = "33333333-3333-3333-3333-333333333333";

  const availableRepos = [
    { id: mockRepoId, fullName: "devorbyx/api-gateway" },
    { id: "44444444-4444-4444-4444-444444444444", fullName: "devorbyx/web-client" },
  ];

  let originalFetch: typeof global.fetch;
  let capturedFetchCalls: Array<{ url: string; options: any }> = [];

  beforeEach(() => {
    originalFetch = global.fetch;
    capturedFetchCalls = [];
    process.env.LITELLM_PROXY_URL = "http://localhost:4000";
    process.env.LITELLM_MASTER_KEY = "test_litellm_master_key";
  });

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("The Extraction Parser Test: accurately extracts title, description, likely repo, referenced files, and errors", async () => {
    const sampleEmailBody = `
Hey team,
We are seeing a 500 Internal Server Error when users hit the auth callback endpoint on devorbyx/api-gateway.
The error trace is:
TypeError: Cannot read properties of undefined (reading 'access_token')
    at handleAuthCallback (/apps/api/src/auth/handler.ts:45:12)
    at processTicksAndRejections (node:internal/process/task_queues:95:5)

Also looks like /apps/api/src/config/oauth.ts has missing environment variables.
Please fix this ASAP.
    `.trim();

    global.fetch = (async (url: string, options: any) => {
      capturedFetchCalls.push({ url: String(url), options });
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: "Fix 500 error in auth callback handling",
                  description:
                    "Users encounter 500 error when reaching auth callback due to undefined access_token. Missing environment variables in oauth config.",
                  likely_repo: "devorbyx/api-gateway",
                  referenced_files: [
                    "/apps/api/src/auth/handler.ts",
                    "/apps/api/src/config/oauth.ts",
                  ],
                  referenced_errors: [
                    "TypeError: Cannot read properties of undefined (reading 'access_token')",
                  ],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const result = await extractIntakeContext({
      rawText: sampleEmailBody,
      subject: "Critical Auth Failure on Staging",
      orgId: mockOrgId,
      userId: mockUserId,
      availableRepos,
    });

    expect(result.context.title).toBe("Fix 500 error in auth callback handling");
    expect(result.context.likely_repo).toBe("devorbyx/api-gateway");
    expect(result.suggestedRepoId).toBe(mockRepoId);
    expect(result.context.referenced_files).toContain("/apps/api/src/auth/handler.ts");
    expect(result.context.referenced_files).toContain("/apps/api/src/config/oauth.ts");
    expect(result.context.referenced_errors[0]).toContain(
      "TypeError: Cannot read properties of undefined"
    );

    // Verify LiteLLM request metadata contains org_id and user_id for budget and PII hooks
    expect(capturedFetchCalls.length).toBe(1);
    const reqBody = JSON.parse(capturedFetchCalls[0].options.body);
    expect(reqBody.metadata.org_id).toBe(mockOrgId);
    expect(reqBody.metadata.user_id).toBe(mockUserId);
    expect(reqBody.litellm_metadata.org_id).toBe(mockOrgId);
  });

  it("Ambiguous or Unmentioned Repository: sets suggestedRepoId to NULL without failing", async () => {
    global.fetch = (async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: "Database connection timeout during peak hours",
                  description: "Database connection pool exhausted during high load.",
                  likely_repo: null,
                  referenced_files: [],
                  referenced_errors: ["ConnectionTimeoutError: Pool exhausted"],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const result = await extractIntakeContext({
      rawText: "Database connection pool exhausted",
      orgId: mockOrgId,
      userId: mockUserId,
      availableRepos,
    });

    expect(result.suggestedRepoId).toBeNull();
    expect(result.context.likely_repo).toBeNull();
    expect(result.context.title).toBe("Database connection timeout during peak hours");
  });

  it("Low-Context Messages: flags for user review and provides generic description", async () => {
    global.fetch = (async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: "User Reported Issue: Limited Context Provided",
                  description:
                    "User reported an issue with limited context. Original message: 'please check this'. Flagged for review.",
                  likely_repo: null,
                  referenced_files: [],
                  referenced_errors: [],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const result = await extractIntakeContext({
      rawText: "please check this",
      orgId: mockOrgId,
      userId: mockUserId,
      availableRepos,
    });

    expect(result.suggestedRepoId).toBeNull();
    expect(result.context.title).toContain("Limited Context Provided");
    expect(result.context.description.toLowerCase()).toContain("limited context");
    expect(result.context.description).toContain("Flagged for user review");
  });

  it("Tenant Isolation: repo outside organization's available repos is rejected as suggestedRepoId", async () => {
    global.fetch = (async () => {
      return new Response(
        JSON.stringify({
          choices: [
            {
              message: {
                content: JSON.stringify({
                  title: "Issue in foreign repo",
                  description: "Foreign repo issue description",
                  likely_repo: "attacker-org/malicious-repo",
                  referenced_files: [],
                  referenced_errors: [],
                }),
              },
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    }) as unknown as typeof fetch;

    const result = await extractIntakeContext({
      rawText: "Check attacker-org/malicious-repo",
      orgId: mockOrgId,
      userId: mockUserId,
      availableRepos, // only contains devorbyx/api-gateway and devorbyx/web-client
    });

    // Tenant isolation: foreign repo must NEVER become suggestedRepoId
    expect(result.suggestedRepoId).toBeNull();
    expect(result.context.likely_repo).toBe("attacker-org/malicious-repo");
  });

  it("Graceful Fallback: handles LiteLLM HTTP errors without throwing", async () => {
    global.fetch = (async () => {
      return new Response("Service Unavailable", { status: 503 });
    }) as unknown as typeof fetch;

    const result = await extractIntakeContext({
      rawText: "Error in /src/routes/login.ts: Fatal error connecting to redis",
      subject: "Login error",
      orgId: mockOrgId,
      userId: mockUserId,
      availableRepos,
    });

    expect(result.context.title).toBe("Login error");
    expect(result.context.referenced_files).toContain("/src/routes/login.ts");
    expect(result.suggestedRepoId).toBeNull();
  });
});
