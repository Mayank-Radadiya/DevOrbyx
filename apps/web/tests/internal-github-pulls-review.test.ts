import { describe, expect, test, beforeEach, afterEach, mock, spyOn } from "bun:test";
import { POST } from "@/app/api/internal/github/pulls/review/route";
import * as githubLib from "@/lib/github";
import { AI_FOOTER, mapToGitHubReviewEvent, prReviewIdempotencyMarker } from "@/lib/internal-auth";
import { mapApprovalStatusToActionStatus } from "@/lib/ai-actions";
import { db, readDb } from "@/db";

mock.module("@/lib/webhooks/dispatch", () => ({
  dispatchWebhookEvent: async () => ({ matched: 0, delivered: 0, failed: 0 }),
}));

type MockDbChain = Record<string, any>;
const dbMock = db as unknown as Record<string, any>;

describe("Task 63: Internal GitHub PR Summary Publisher API (/api/internal/github/pulls/review)", () => {
  const originalEnv = { ...process.env };
  const VALID_SECRET = "devorbyx_dev_internal_api_secret_32chars_long!!";
  let octokitSpy: ReturnType<typeof spyOn> | null = null;
  const dbSpies: Array<ReturnType<typeof spyOn>> = [];
  let insertCalls: any[] = [];

  beforeEach(() => {
    process.env = { ...originalEnv };
    process.env.INTERNAL_API_SECRET = VALID_SECRET;
    octokitSpy = null;
  });

  afterEach(() => {
    process.env = { ...originalEnv };
    if (octokitSpy) {
      octokitSpy.mockRestore();
      octokitSpy = null;
    }
    for (const s of dbSpies) s.mockRestore();
    dbSpies.length = 0;
  });

  /**
   * Stubs the AI-action ledger writes (repo lookup + insert) so route tests
   * never touch the real database. Captures inserted rows in `insertCalls`.
   */
  function stubAiActionLedger(opts: { repoFound?: boolean } = {}) {
    insertCalls = [];
    dbSpies.push(
      spyOn(dbMock, "select").mockReturnValue({
        from: () => ({
          innerJoin: () => ({
            where: () => ({
              limit: async () =>
                opts.repoFound === false ? [] : [{ orgId: "org-uuid-1", id: "repo-uuid-1" }],
            }),
          }),
        }),
      } as MockDbChain)
    );
    dbSpies.push(
      spyOn(dbMock, "insert").mockImplementation(
        () =>
          ({
            values: async (vals: unknown) => {
              insertCalls.push(vals);
            },
          }) as unknown as MockDbChain
      )
    );
  }

  function stubGuardrailLookups() {
    const auditReadDb = readDb as unknown as { select: () => unknown };
    dbSpies.push(
      spyOn(auditReadDb, "select").mockReturnValue({
        from: () => ({ where: async () => [] }),
      })
    );
    dbSpies.push(
      spyOn(dbMock, "select").mockImplementation(() => {
        const whereObj = {
          limit: async () => [{ orgId: "org-uuid-1", id: "repo-uuid-1" }],
          then: (resolve: any) =>
            resolve([
              {
                id: "guardrail-uuid-1",
                name: "No Hardcoded Secrets",
                severity: "critical",
              },
            ]),
        };
        return {
          from: () => ({
            where: () => whereObj,
            innerJoin: () => ({ where: () => whereObj }),
          }),
        } as unknown as MockDbChain;
      })
    );

    dbSpies.push(
      spyOn(dbMock, "insert").mockImplementation(() => {
        return {
          values: (vals: any) => {
            const valsArray = Array.isArray(vals) ? vals : [vals];
            insertCalls.push(vals);
            return {
              returning: async () => valsArray.map((v, i) => ({ id: `inserted-id-${i}` })),
            };
          },
        } as unknown as MockDbChain;
      })
    );
  }

  function createRequest(body: unknown, headers: Record<string, string> = {}): Request {
    return new Request("http://localhost:3000/api/internal/github/pulls/review", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  }

  function mockOctokitWithComments(opts: {
    existingComments?: Array<{ id: number; body?: string }>;
    onCreate?: (args: any) => void;
    createdId?: number;
  }) {
    let createCommentPayload: any = null;
    const octokit = {
      rest: {
        issues: {
          listComments: mock(async () => ({ data: opts.existingComments ?? [] })),
          createComment: mock(async (args: any) => {
            createCommentPayload = args;
            opts.onCreate?.(args);
            return { data: { id: opts.createdId ?? 776655 } };
          }),
        },
      },
    };
    return { octokit, getPayload: () => createCommentPayload };
  }

  describe("AI Action Status Mapping", () => {
    test("maps approval statuses to ledger statuses", () => {
      expect(mapApprovalStatusToActionStatus("APPROVE")).toBe("approved");
      expect(mapApprovalStatusToActionStatus("approve")).toBe("approved");
      expect(mapApprovalStatusToActionStatus("REQUEST_CHANGES")).toBe("changes_requested");
      expect(mapApprovalStatusToActionStatus("COMMENT")).toBe("commented");
      expect(mapApprovalStatusToActionStatus("UNKNOWN")).toBe("commented");
    });
  });

  describe("Approval Status Mapping", () => {
    test("maps APPROVE correctly", () => {
      expect(mapToGitHubReviewEvent("APPROVE")).toBe("APPROVE");
      expect(mapToGitHubReviewEvent("approve")).toBe("APPROVE");
    });

    test("maps REQUEST_CHANGES correctly", () => {
      expect(mapToGitHubReviewEvent("REQUEST_CHANGES")).toBe("REQUEST_CHANGES");
      expect(mapToGitHubReviewEvent("request_changes")).toBe("REQUEST_CHANGES");
    });

    test("defaults all other verdicts to COMMENT", () => {
      expect(mapToGitHubReviewEvent("COMMENT")).toBe("COMMENT");
      expect(mapToGitHubReviewEvent("UNKNOWN")).toBe("COMMENT");
      expect(mapToGitHubReviewEvent(undefined)).toBe("COMMENT");
    });
  });

  describe("Authentication & Security Controls", () => {
    test("returns 401 Unauthorized when X-Internal-Secret is missing", async () => {
      const req = createRequest({
        installation_id: 12345,
        repo_full_name: "test-org/test-repo",
        pr_number: 10,
        commit_sha: "abc1234",
        summary: "LGTM",
      });

      const res = await POST(req as any);
      expect(res.status).toBe(401);
    });

    test("returns 401 Unauthorized when X-Internal-Secret is invalid", async () => {
      const req = createRequest(
        {
          installation_id: 12345,
          repo_full_name: "test-org/test-repo",
          pr_number: 10,
          commit_sha: "abc1234",
          summary: "LGTM",
        },
        { "X-Internal-Secret": "invalid_secret" }
      );

      const res = await POST(req as any);
      expect(res.status).toBe(401);
    });
  });

  describe("Summary Comment Publication (Task 63: posted as PR comment via issues:write)", () => {
    test("successfully posts structured summary comment with Task 62 breakdown and inline findings", async () => {
      stubAiActionLedger();

      const { octokit, getPayload } = mockOctokitWithComments({ createdId: 776655 });
      octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockImplementation(
        () => octokit as any
      );

      const req = createRequest(
        {
          installation_id: 554433,
          repo_full_name: "facebook/react",
          pr_number: 123,
          commit_sha: "9f8e7d6c",
          summary: "Excellent architectural refactor. All guardrails passed.",
          what_changed: "Extracted the data layer into a shared package.",
          why: "Reduces duplication between web and api apps.",
          impact: "No runtime behavior change; build graph updated.",
          inline_comments: [
            {
              path: "src/index.ts",
              line: 42,
              body: "Consider using Object.freeze here.",
            },
          ],
          approval_status: "APPROVE",
        },
        { "X-Internal-Secret": VALID_SECRET }
      );

      const res = await POST(req as any);
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.comment_id).toBe(776655);
      expect(data.idempotent_skipped).toBe(false);
      expect(data.inline_comments_count).toBe(1);

      const payload = getPayload();
      expect(payload).toBeDefined();
      expect(payload.owner).toBe("facebook");
      expect(payload.repo).toBe("react");
      expect(payload.issue_number).toBe(123);
      // Task 63 spec: summary posted as a PR comment containing the AI footer
      expect(payload.body).toContain("## 🤖 AI Pull Request Summary");
      expect(payload.body).toContain("Excellent architectural refactor. All guardrails passed.");
      expect(payload.body).toContain(
        "### What changed\nExtracted the data layer into a shared package."
      );
      expect(payload.body).toContain("### Why\nReduces duplication between web and api apps.");
      expect(payload.body).toContain(
        "### Impact\nNo runtime behavior change; build graph updated."
      );
      expect(payload.body).toContain("### 📝 Inline Findings");
      expect(payload.body).toContain("- **`src/index.ts:42`**: Consider using Object.freeze here.");
      expect(payload.body).toContain(AI_FOOTER);
      expect(payload.body).toContain(prReviewIdempotencyMarker("9f8e7d6c"));

      // Task 81: successful publish must append exactly one ledger row
      expect(insertCalls).toHaveLength(1);
      expect(insertCalls[0]).toMatchObject({
        orgId: "org-uuid-1",
        repoId: "repo-uuid-1",
        actionType: "pr_review",
        githubNumber: 123,
        githubUrl: "https://github.com/facebook/react/pull/123",
        summary: "Excellent architectural refactor. All guardrails passed.",
        status: "approved",
      });
    });

    test("Telemetry Isolation: database logging failure still returns 200 to the Temporal worker", async () => {
      const { octokit } = mockOctokitWithComments({ createdId: 24680 });
      octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockImplementation(
        () => octokit as any
      );

      // Repo lookup succeeds, but the insert blows up
      dbSpies.push(
        spyOn(dbMock, "select").mockReturnValue({
          from: () => ({
            innerJoin: () => ({
              where: () => ({
                limit: async () => [{ orgId: "org-uuid-1", id: "repo-uuid-1" }],
              }),
            }),
          }),
        } as MockDbChain)
      );
      dbSpies.push(
        spyOn(dbMock, "insert").mockImplementation(() => {
          throw new Error("ECONNREFUSED: database unreachable");
        }) as unknown as MockDbChain
      );

      const req = createRequest(
        {
          installation_id: 554433,
          repo_full_name: "facebook/react",
          pr_number: 123,
          commit_sha: "9f8e7d6c",
          summary: "Summary that publishes fine even when telemetry fails.",
          approval_status: "APPROVE",
        },
        { "X-Internal-Secret": VALID_SECRET }
      );

      const res = await POST(req as any);
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.comment_id).toBe(24680);
    });

    test("Idempotency: skips duplicate summary on the same commit SHA via hidden marker", async () => {
      stubAiActionLedger();

      let createCalled = false;
      const { octokit } = mockOctokitWithComments({
        createdId: 111111,
        existingComments: [
          {
            id: 998811,
            body: `${prReviewIdempotencyMarker("sha_already_reviewed")}\n\nOlder summary\n\n---\n${AI_FOOTER}`,
          },
        ],
        onCreate: () => {
          createCalled = true;
        },
      });

      octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockImplementation(
        () => octokit as any
      );

      const req = createRequest(
        {
          installation_id: 12345,
          repo_full_name: "org/repo",
          pr_number: 55,
          commit_sha: "sha_already_reviewed",
          summary: "Another review attempt on same commit",
          approval_status: "COMMENT",
        },
        { "X-Internal-Secret": VALID_SECRET }
      );

      const res = await POST(req as any);
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.comment_id).toBe(998811);
      expect(data.idempotent_skipped).toBe(true);
      expect(createCalled).toBe(false);

      // Task 81: idempotent skip must NOT append a duplicate ledger row
      expect(insertCalls).toHaveLength(0);
    });

    test("New commit SHA on synchronize publishes a fresh comment (marker is per-commit)", async () => {
      stubAiActionLedger();

      const { octokit, getPayload } = mockOctokitWithComments({
        createdId: 222333,
        existingComments: [
          {
            id: 111000,
            body: `${prReviewIdempotencyMarker("older_commit_sha")}\n\nPrevious summary\n\n---\n${AI_FOOTER}`,
          },
        ],
      });

      octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockImplementation(
        () => octokit as any
      );

      const req = createRequest(
        {
          installation_id: 12345,
          repo_full_name: "org/repo",
          pr_number: 55,
          commit_sha: "new_commit_sha",
          summary: "Fresh review for the newly pushed commit.",
          approval_status: "COMMENT",
        },
        { "X-Internal-Secret": VALID_SECRET }
      );

      const res = await POST(req as any);
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.idempotent_skipped).toBe(false);
      expect(getPayload().body).toContain(prReviewIdempotencyMarker("new_commit_sha"));
    });
  });

  describe("Inline Findings Embedding", () => {
    test("embeds all normalized inline comments as markdown bullets in the summary comment", async () => {
      stubAiActionLedger();

      const { octokit, getPayload } = mockOctokitWithComments({ createdId: 54321 });
      octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockImplementation(
        () => octokit as any
      );

      const req = createRequest(
        {
          installation_id: 998800,
          repo_full_name: "org/repo",
          pr_number: 88,
          commit_sha: "sha_with_findings",
          summary: "Summary of changes requiring attention.",
          inline_comments: [
            {
              path: "src/auth/jwt.ts",
              line: 999,
              body: "Potential token expiration bug here.",
            },
            {
              file_path: "src/db/client.ts",
              line_number: 15,
              comment: "Missing connection timeout config.",
            },
          ],
          approval_status: "REQUEST_CHANGES",
        },
        { "X-Internal-Secret": VALID_SECRET }
      );

      const res = await POST(req as any);
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.comment_id).toBe(54321);
      expect(data.inline_comments_count).toBe(2);

      const body = getPayload().body;
      expect(body).toContain("Summary of changes requiring attention.");
      expect(body).toContain("### 📝 Inline Findings");
      expect(body).toContain("- **`src/auth/jwt.ts:999`**: Potential token expiration bug here.");
      expect(body).toContain("- **`src/db/client.ts:15`**: Missing connection timeout config.");
      expect(body).toContain(AI_FOOTER);

      // Task 81: publish logs exactly one ledger row with changes_requested
      expect(insertCalls).toHaveLength(1);
      expect(insertCalls[0]).toMatchObject({
        actionType: "pr_review",
        githubNumber: 88,
        status: "changes_requested",
      });
    });
  });

  describe("Task 94: Guardrail Observability Integration", () => {
    test("The Integration Trigger Test: Triggering a violation logs to guardrail_logs and writes guardrail.violation_detected to audit_logs", async () => {
      insertCalls = [];

      const { octokit, getPayload } = mockOctokitWithComments({ createdId: 889900 });
      octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockImplementation(
        () => octokit as any
      );

      stubGuardrailLookups();

      const req = createRequest(
        {
          installation_id: 12345,
          repo_full_name: "devorbyx/secure-repo",
          pr_number: 77,
          commit_sha: "c0ffee123",
          summary: "Changes have guardrail violations.",
          inline_comments: [
            {
              path: "src/secret.ts",
              line: 10,
              body: "Hardcoded secret detected.",
            },
          ],
          guardrail_violations: [
            {
              rule: "No Hardcoded Secrets",
              file_path: "src/secret.ts",
              line_number: 10,
              severity: "critical",
              explanation: "API token 'sk_live_1234567890abcdef12345678' is hardcoded.",
            },
          ],
          approval_status: "REQUEST_CHANGES",
        },
        { "X-Internal-Secret": VALID_SECRET }
      );

      const res = await POST(req as any);
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.comment_id).toBe(889900);
      expect(getPayload().issue_number).toBe(77);

      // Verify that guardrailLogs and auditLogs were captured
      expect(insertCalls.length).toBeGreaterThanOrEqual(2);

      const allEntries = insertCalls.flatMap((call) => (Array.isArray(call) ? call : [call]));

      // Find the guardrail log insert
      const guardrailLogEntry = allEntries.find(
        (entry) => entry.pullRequestNumber === 77 && entry.filePath === "src/secret.ts"
      );

      expect(guardrailLogEntry).toBeDefined();
      expect(guardrailLogEntry.orgId).toBe("org-uuid-1");
      expect(guardrailLogEntry.repoId).toBe("repo-uuid-1");
      expect(guardrailLogEntry.severity).toBe("critical");
      expect(guardrailLogEntry.message).not.toContain("sk_live_1234567890abcdef12345678");
      expect(guardrailLogEntry.message).toContain("[REDACTED]");

      // Find the audit log insert
      const auditLogEntry = allEntries.find(
        (entry) => entry.action === "guardrail.violation_detected"
      );

      expect(auditLogEntry).toBeDefined();
      expect(auditLogEntry.orgId).toBe("org-uuid-1");
      expect(auditLogEntry.targetType).toBe("guardrail");
      expect(auditLogEntry.metadata.pullRequestNumber).toBe(77);
      expect(auditLogEntry.metadata.message).toContain("[REDACTED]");
    });
  });
});
