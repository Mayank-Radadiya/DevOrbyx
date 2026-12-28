import { describe, expect, it, spyOn, beforeEach, afterEach } from "bun:test";
import { NextRequest } from "next/server";
import { GET as provenanceGet } from "../src/app/api/repos/[repoId]/provenance/route";
import { auth } from "../src/lib/auth";
import { db } from "../src/db";
import * as githubLib from "../src/lib/github";
import * as rbacLib from "../src/lib/rbac";
import * as vectorSearchLib from "../src/lib/ai/vector-search";
import { useEmptyIpAllowlist } from "./setup/ip-allowlist";

type MockAuthApi = {
  getSession: (ctx?: unknown) => Promise<unknown>;
};
const authApi = auth.api as unknown as MockAuthApi;

const testUserId = "a1111111-1111-1111-1111-111111111111";
const testOrgId = "b1111111-1111-1111-1111-111111111111";
const testRepoId = "c1111111-1111-1111-1111-111111111111";
const testCommitSha = "e4f8b1c2d3e4f8b1c2d3e4f8b1c2d3e4f8b1c2d3";

const mockAuthUser = {
  id: testUserId,
  email: "developer@devorbit.com",
  name: "Jane Doe",
  avatarUrl: "https://github.com/janedoe.png",
  githubId: "98765432",
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const mockAuthSession = {
  id: "sess_provenance_test_123",
  userId: testUserId,
  token: "valid_provenance_token",
  expiresAt: new Date(Date.now() + 3600000),
  createdAt: new Date(),
  updatedAt: new Date(),
  ipAddress: "127.0.0.1",
  userAgent: "Provenance-Tester/1.0",
};

const mockActiveRepo = {
  id: testRepoId,
  orgId: testOrgId,
  fullName: "acme/devorbit-engine",
  defaultBranch: "main",
  isActive: true,
};

const mockOrg = {
  id: testOrgId,
  githubInstallationId: "123456",
};

const mockGraphQLBlameResponse = {
  repository: {
    object: {
      oid: testCommitSha,
      blame: {
        ranges: [
          {
            startingLine: 1,
            endingLine: 50,
            age: 1,
            commit: {
              oid: testCommitSha,
              message:
                "feat(auth): add MFA support (#42)\n\nImplements multi-factor authentication RFC-012",
              committedDate: "2026-08-15T14:30:00Z",
              author: {
                name: "Jane Doe",
                email: "jane@example.com",
                avatarUrl: "https://github.com/janedoe.png",
                user: {
                  login: "janedoe",
                  name: "Jane Doe",
                  avatarUrl: "https://github.com/janedoe.png",
                },
              },
              associatedPullRequests: {
                nodes: [
                  {
                    number: 42,
                    title: "feat(auth): add MFA support",
                    url: "https://github.com/acme/devorbit-engine/pull/42",
                    state: "MERGED",
                    body: "Implements MFA as discussed in RFC-012.",
                    mergedAt: "2026-08-15T15:00:00Z",
                    author: {
                      login: "janedoe",
                    },
                    closingIssuesReferences: {
                      nodes: [
                        {
                          number: 10,
                          title: "Support multi-factor authentication",
                          url: "https://github.com/acme/devorbit-engine/issues/10",
                          state: "CLOSED",
                        },
                      ],
                    },
                  },
                ],
              },
            },
          },
        ],
      },
    },
  },
};

describe("Task 187: Code Provenance API (GET /api/repos/[repoId]/provenance)", () => {
  useEmptyIpAllowlist(testOrgId);

  let getSessionSpy: ReturnType<typeof spyOn>;
  let getUserOrgRoleSpy: ReturnType<typeof spyOn>;
  let getInstallationOctokitSpy: ReturnType<typeof spyOn>;
  let findRelevantCodeSpy: ReturnType<typeof spyOn>;

  let mockGraphQLFn: ReturnType<typeof spyOn>;
  let mockListPullsFn: ReturnType<typeof spyOn>;
  let mockOctokitInstance: any;

  beforeEach(() => {
    getSessionSpy = spyOn(authApi, "getSession").mockResolvedValue({
      user: mockAuthUser,
      session: mockAuthSession,
    });

    getUserOrgRoleSpy = spyOn(rbacLib, "getUserOrgRole").mockResolvedValue("viewer");

    mockGraphQLFn = spyOn({ fn: async () => mockGraphQLBlameResponse }, "fn").mockResolvedValue(
      mockGraphQLBlameResponse
    );

    mockListPullsFn = spyOn({ fn: async () => ({ data: [] }) }, "fn").mockResolvedValue({
      data: [],
    });

    mockOctokitInstance = {
      graphql: mockGraphQLFn,
      rest: {
        repos: {
          listPullRequestsAssociatedWithCommit: mockListPullsFn,
        },
      },
    };

    getInstallationOctokitSpy = spyOn(githubLib, "getInstallationOctokit").mockReturnValue(
      mockOctokitInstance as any
    );

    findRelevantCodeSpy = spyOn(vectorSearchLib, "findRelevantCode").mockResolvedValue([]);
  });

  afterEach(() => {
    getSessionSpy.mockRestore();
    getUserOrgRoleSpy.mockRestore();
    getInstallationOctokitSpy.mockRestore();
    findRelevantCodeSpy.mockRestore();
  });

  function setupDbMocks(options?: {
    repo?: any;
    org?: any;
    memberships?: rbacLib.UserMembership[];
    embeddings?: any[];
    customRules?: any[];
  }) {
    const repoRecord = options?.repo !== undefined ? options.repo : mockActiveRepo;
    const orgRecord = options?.org !== undefined ? options.org : mockOrg;
    const embeddingsRows = options?.embeddings || [];
    const rulesRows = options?.customRules || [];

    return spyOn(db, "select").mockImplementation(((fields?: any) => {
      // 1. Repo lookup: selects id, orgId, fullName, defaultBranch, isActive
      if (fields && fields.fullName) {
        return {
          from: () => ({
            where: () => ({
              limit: () => Promise.resolve(repoRecord ? [repoRecord] : []),
            }),
          }),
        };
      }

      if (fields?.role) {
        return {
          from: () => ({
            where: () => ({
              limit: async () => options?.memberships ?? [],
            }),
          }),
        };
      }

      // 2. Org lookup: selects githubInstallationId
      if (fields && fields.githubInstallationId) {
        return {
          from: () => ({
            where: () => ({
              limit: () => Promise.resolve(orgRecord ? [orgRecord] : []),
            }),
          }),
        };
      }

      // 3. Custom rules lookup: selects name, description, severity, fileGlob
      if (fields && fields.regexPattern === undefined && fields.severity && fields.fileGlob) {
        return {
          from: () => ({
            where: () => ({
              limit: () => Promise.resolve(rulesRows),
            }),
          }),
        };
      }

      // 4. Embeddings / Project Brain lookup
      return {
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve(embeddingsRows),
          }),
        }),
      };
    }) as any);
  }

  describe("The Provenance Aggregation Test (Happy Path)", () => {
    it("successfully merges commit author, commit SHA, PR, issue, and Project Brain context into expected JSON contract", async () => {
      const mockEmbeddingsRows = [
        {
          id: "emb-1",
          chunkType: "doc",
          filePath: "docs/adr/003-mfa.md",
          chunkText:
            "RFC-012: Multi-factor authentication is required for all administrative endpoints.",
          metadata: { title: "ADR 003: Multi-Factor Authentication" },
          repoCommitSha: testCommitSha,
        },
        {
          id: "emb-2",
          chunkType: "pr",
          filePath: null,
          chunkText:
            "Pull Request #42 [merged]: feat(auth): add MFA support\n\nImplements MFA per RFC-012.",
          metadata: { entity_name: "#42" },
          repoCommitSha: testCommitSha,
        },
      ];

      const mockRulesRows = [
        {
          name: "Auth Guardrails",
          description: "Require MFA verification for administrative sensitive actions.",
          severity: "high",
          fileGlob: "src/auth/**",
        },
      ];

      const selectSpy = setupDbMocks({
        embeddings: mockEmbeddingsRows,
        customRules: mockRulesRows,
      });

      const req = new NextRequest(
        `http://localhost:3000/api/repos/${testRepoId}/provenance?file=src/auth/mfa.ts&line=42`
      );

      const res = await provenanceGet(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();

      // 1. Assert commit SHA and commit author
      expect(data.commitSha).toBe(testCommitSha);
      expect(data.commit.sha).toBe(testCommitSha);
      expect(data.commit.author.name).toBe("Jane Doe");
      expect(data.commit.author.username).toBe("janedoe");
      expect(data.author.name).toBe("Jane Doe");
      expect(data.author.username).toBe("janedoe");

      // 2. Assert introducing Pull Request and Issue
      expect(data.pullRequest).toBeDefined();
      expect(data.pullRequest.number).toBe(42);
      expect(data.pullRequest.title).toBe("feat(auth): add MFA support");
      expect(data.pullRequest.state).toBe("MERGED");
      expect(data.prLink).toBe("https://github.com/acme/devorbit-engine/pull/42");

      expect(data.issue).toBeDefined();
      expect(data.issue.number).toBe(10);
      expect(data.issue.title).toBe("Support multi-factor authentication");
      expect(data.issueLink).toBe("https://github.com/acme/devorbit-engine/issues/10");

      // 3. Assert Project Brain context
      expect(data.projectBrain).toBeDefined();
      expect(data.projectBrain.available).toBe(true);
      expect(data.projectBrain.summary).toContain("Jane Doe");
      expect(data.projectBrain.summary).toContain("PR #42");
      expect(data.projectBrain.technicalDesign.length).toBeGreaterThan(0);
      expect(data.projectBrain.standingRules.length).toBeGreaterThan(0);
      expect(data.projectBrain.standingRules[0].name).toBe("Auth Guardrails");
      expect(data.projectBrain.chunks.length).toBe(2);

      // 4. Assert line and file metadata
      expect(data.file).toBe("src/auth/mfa.ts");
      expect(data.line).toBe(42);
      expect(data.lineRange.startingLine).toBe(1);
      expect(data.lineRange.endingLine).toBe(50);

      selectSpy.mockRestore();
    });

    it("synthesizes semantic context from pgvector vector search when embeddings rows are returned by similarity", async () => {
      findRelevantCodeSpy.mockResolvedValueOnce([
        {
          id: "vec-1",
          filePath: "docs/security.md",
          codeChunk: "All authentication modules must adhere to NIST 800-63 guidelines.",
          similarity: 0.94,
          chunkType: "doc",
          metadata: { title: "Security Guidelines" },
        },
      ]);

      const selectSpy = setupDbMocks({ embeddings: [], customRules: [] });

      const req = new NextRequest(
        `http://localhost:3000/api/repos/${testRepoId}/provenance?file=src/auth/mfa.ts&line=15`
      );

      const res = await provenanceGet(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();

      expect(data.projectBrain.available).toBe(true);
      expect(data.projectBrain.technicalDesign.length).toBe(1);
      expect(data.projectBrain.technicalDesign[0].content).toContain("NIST 800-63");

      selectSpy.mockRestore();
    });
  });

  describe("Edge Case: Uncommitted or Sync Lag", () => {
    it("gracefully returns commit data while explicitly noting semantic AI context is currently unavailable", async () => {
      const selectSpy = setupDbMocks({
        embeddings: [],
        customRules: [],
      });

      const req = new NextRequest(
        `http://localhost:3000/api/repos/${testRepoId}/provenance?file=src/auth/mfa.ts&line=42`
      );

      const res = await provenanceGet(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();

      // GitHub VCS metadata still present
      expect(data.commitSha).toBe(testCommitSha);
      expect(data.author.name).toBe("Jane Doe");
      expect(data.pullRequest.number).toBe(42);

      // Semantic context is gracefully flagged as unavailable
      expect(data.projectBrain.available).toBe(false);
      expect(data.projectBrain.summary).toBeNull();
      expect(data.projectBrain.message).toContain("Semantic AI context is currently unavailable");
      expect(data.projectBrain.chunks).toHaveLength(0);

      selectSpy.mockRestore();
    });
  });

  describe("Governance & RBAC Enforcement", () => {
    it("returns 401 Unauthorized when request lacks authentication", async () => {
      getSessionSpy.mockResolvedValueOnce(null);

      const req = new NextRequest(
        `http://localhost:3000/api/repos/${testRepoId}/provenance?file=src/auth.ts&line=1`
      );
      const res = await provenanceGet(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toContain("Unauthorized");
    });

    it("returns 404 when the caller has no membership in the repository's org", async () => {
      getUserOrgRoleSpy.mockResolvedValueOnce(null);
      const selectSpy = setupDbMocks();

      const req = new NextRequest(
        `http://localhost:3000/api/repos/${testRepoId}/provenance?file=src/auth.ts&line=1`
      );
      const res = await provenanceGet(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      expect(res.status).toBe(404);
      const data = await res.json();
      expect(data.error).toBe("Repository not found or inactive");
      expect(getUserOrgRoleSpy).toHaveBeenCalledWith(testUserId, testOrgId);

      selectSpy.mockRestore();
    });

    it("conceals repositories outside the caller's organization", async () => {
      getUserOrgRoleSpy.mockRestore();
      const selectSpy = setupDbMocks({
        memberships: [{ orgId: "eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee", role: "owner" }],
      });

      const req = new NextRequest(
        `http://localhost:3000/api/repos/${testRepoId}/provenance?file=src/auth.ts&line=1`
      );
      const res = await provenanceGet(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      selectSpy.mockRestore();
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "Repository not found or inactive" });
      expect(getInstallationOctokitSpy).not.toHaveBeenCalled();
    });
  });

  describe("Validation & Error Edge Cases", () => {
    it("returns 400 Bad Request if repoId is not a valid UUID", async () => {
      const req = new NextRequest(
        "http://localhost:3000/api/repos/not-a-valid-uuid/provenance?file=src/auth.ts&line=1"
      );
      const res = await provenanceGet(req, {
        params: Promise.resolve({ repoId: "not-a-valid-uuid" }),
      });

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Invalid repository ID format");
    });

    it("returns 400 Bad Request if 'file' query parameter is missing or empty", async () => {
      const selectSpy = setupDbMocks();

      const req = new NextRequest(
        `http://localhost:3000/api/repos/${testRepoId}/provenance?line=1`
      );
      const res = await provenanceGet(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Missing required 'file' query parameter");

      selectSpy.mockRestore();
    });

    it("returns 400 Bad Request if 'file' contains path traversal tokens", async () => {
      const selectSpy = setupDbMocks();

      const req = new NextRequest(
        `http://localhost:3000/api/repos/${testRepoId}/provenance?file=../../etc/passwd&line=1`
      );
      const res = await provenanceGet(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Path traversal is forbidden");

      selectSpy.mockRestore();
    });

    it("returns 400 Bad Request if 'line' parameter is missing, non-numeric, or <= 0", async () => {
      const selectSpy = setupDbMocks();

      const reqNoLine = new NextRequest(
        `http://localhost:3000/api/repos/${testRepoId}/provenance?file=src/index.ts`
      );
      const resNoLine = await provenanceGet(reqNoLine, {
        params: Promise.resolve({ repoId: testRepoId }),
      });
      expect(resNoLine.status).toBe(400);

      const reqZeroLine = new NextRequest(
        `http://localhost:3000/api/repos/${testRepoId}/provenance?file=src/index.ts&line=0`
      );
      const resZeroLine = await provenanceGet(reqZeroLine, {
        params: Promise.resolve({ repoId: testRepoId }),
      });
      expect(resZeroLine.status).toBe(400);

      const reqNaNLine = new NextRequest(
        `http://localhost:3000/api/repos/${testRepoId}/provenance?file=src/index.ts&line=abc`
      );
      const resNaNLine = await provenanceGet(reqNaNLine, {
        params: Promise.resolve({ repoId: testRepoId }),
      });
      expect(resNaNLine.status).toBe(400);

      selectSpy.mockRestore();
    });

    it("returns 404 Not Found if repository does not exist or is inactive", async () => {
      const selectSpy = setupDbMocks({ repo: null });

      const req = new NextRequest(
        `http://localhost:3000/api/repos/${testRepoId}/provenance?file=src/auth.ts&line=1`
      );
      const res = await provenanceGet(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      expect(res.status).toBe(404);
      const data = await res.json();
      expect(data.error).toContain("Repository not found or inactive");

      selectSpy.mockRestore();
    });

    it("returns 422 Unprocessable Entity if GitHub App is not installed for the org", async () => {
      const selectSpy = setupDbMocks({ org: { id: testOrgId, githubInstallationId: null } });

      const req = new NextRequest(
        `http://localhost:3000/api/repos/${testRepoId}/provenance?file=src/auth.ts&line=1`
      );
      const res = await provenanceGet(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      expect(res.status).toBe(422);
      const data = await res.json();
      expect(data.error).toContain("GitHub App not installed");

      selectSpy.mockRestore();
    });

    it("returns 404 Not Found when GitHub file is not found at the revision", async () => {
      mockGraphQLFn.mockResolvedValueOnce({
        repository: {
          object: {
            oid: testCommitSha,
            blame: null,
          },
        },
      });

      const selectSpy = setupDbMocks();

      const req = new NextRequest(
        `http://localhost:3000/api/repos/${testRepoId}/provenance?file=src/non-existent.ts&line=1`
      );
      const res = await provenanceGet(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      expect(res.status).toBe(404);
      const data = await res.json();
      expect(data.error).toContain("was not found");

      selectSpy.mockRestore();
    });

    it("returns 400 Bad Request when line number exceeds file length in blame", async () => {
      const selectSpy = setupDbMocks();

      const req = new NextRequest(
        `http://localhost:3000/api/repos/${testRepoId}/provenance?file=src/auth/mfa.ts&line=9999`
      );
      const res = await provenanceGet(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("outside the blame range");

      selectSpy.mockRestore();
    });

    it("falls back to REST listPullRequestsAssociatedWithCommit when GraphQL PR nodes are empty", async () => {
      mockGraphQLFn.mockResolvedValueOnce({
        repository: {
          object: {
            oid: testCommitSha,
            blame: {
              ranges: [
                {
                  startingLine: 1,
                  endingLine: 10,
                  commit: {
                    oid: testCommitSha,
                    message: "fix: resolve token expiry",
                    committedDate: "2026-08-20T10:00:00Z",
                    author: { name: "Bob", email: "bob@devorbit.com" },
                    associatedPullRequests: { nodes: [] },
                  },
                },
              ],
            },
          },
        },
      });

      mockListPullsFn.mockResolvedValueOnce({
        data: [
          {
            number: 99,
            title: "fix: resolve token expiry",
            html_url: "https://github.com/acme/devorbit-engine/pull/99",
            state: "closed",
            body: "Fixes token issue",
            user: { login: "bob-dev" },
          },
        ],
      });

      const selectSpy = setupDbMocks();

      const req = new NextRequest(
        `http://localhost:3000/api/repos/${testRepoId}/provenance?file=src/token.ts&line=5`
      );
      const res = await provenanceGet(req, {
        params: Promise.resolve({ repoId: testRepoId }),
      });

      expect(res.status).toBe(200);
      const data = await res.json();
      expect(data.pullRequest.number).toBe(99);
      expect(data.prLink).toBe("https://github.com/acme/devorbit-engine/pull/99");

      selectSpy.mockRestore();
    });
  });
});
