import { describe, expect, test, beforeEach, afterEach, mock, spyOn } from "bun:test";
import { POST } from "@/app/api/internal/github/issues/triage/route";
import * as githubLib from "@/lib/github";
import { AI_FOOTER } from "@/lib/internal-auth";
import { db } from "@/db";

type MockDbChain = Record<string, any>;
const dbMock = db as unknown as Record<string, any>;

describe("Task 65: Internal GitHub Issue Triage Publisher API (/api/internal/github/issues/triage)", () => {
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

  function createRequest(body: unknown, headers: Record<string, string> = {}): Request {
    return new Request("http://localhost:3000/api/internal/github/issues/triage", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...headers,
      },
      body: typeof body === "string" ? body : JSON.stringify(body),
    });
  }

  describe("Authentication & Security Controls (X-Internal-Secret)", () => {
    test("returns 401 Unauthorized when X-Internal-Secret header is missing", async () => {
      const req = createRequest({
        installation_id: 12345,
        repo_full_name: "test-org/test-repo",
        issue_number: 10,
        initial_response: "Hello author",
      });

      const res = await POST(req as any);
      expect(res.status).toBe(401);
      const data = await res.json();
      expect(data.error).toContain("Missing or invalid X-Internal-Secret");
    });

    test("returns 401 Unauthorized when X-Internal-Secret is incorrect", async () => {
      const req = createRequest(
        {
          installation_id: 12345,
          repo_full_name: "test-org/test-repo",
          issue_number: 10,
          initial_response: "Hello author",
        },
        { "X-Internal-Secret": "wrong_secret_key_12345" }
      );

      const res = await POST(req as any);
      expect(res.status).toBe(401);
    });
  });

  describe("Payload Validation", () => {
    test("returns 400 Bad Request when JSON body is malformed", async () => {
      const req = createRequest("not-valid-json-{{{", {
        "X-Internal-Secret": VALID_SECRET,
      });

      const res = await POST(req as any);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Malformed JSON");
    });

    test("returns 400 Bad Request when required fields are missing", async () => {
      const req = createRequest(
        {
          installation_id: 12345,
          // Missing repo_full_name, issue_number, initial_response
        },
        { "X-Internal-Secret": VALID_SECRET }
      );

      const res = await POST(req as any);
      expect(res.status).toBe(400);
      const data = await res.json();
      expect(data.error).toContain("Invalid payload structure");
    });

    test("returns 400 Bad Request when repo_full_name is not in 'owner/repo' format", async () => {
      const req = createRequest(
        {
          installation_id: 12345,
          repo_full_name: "invalidreponame",
          issue_number: 10,
          initial_response: "Test",
        },
        { "X-Internal-Secret": VALID_SECRET }
      );

      const res = await POST(req as any);
      expect(res.status).toBe(400);
    });
  });

  describe("Comment & Label Publishing Execution", () => {
    test("successfully publishes AI comment with transparency footer and adds suggested labels", async () => {
      let createCommentPayload: any = null;
      let addLabelsPayload: any = null;
      stubAiActionLedger();

      const mockOctokit = {
        rest: {
          issues: {
            listComments: mock(async () => ({ data: [] })),
            createComment: mock(async (args: any) => {
              createCommentPayload = args;
              return { data: { id: 98765 } };
            }),
            addLabels: mock(async (args: any) => {
              addLabelsPayload = args;
              return { data: args.labels };
            }),
          },
        },
      };

      octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockImplementation(
        () => mockOctokit as any
      );

      const req = createRequest(
        {
          installation_id: 998877,
          repo_full_name: "acme-corp/super-app",
          issue_number: 42,
          initial_response: "Thank you for submitting this bug report. We are investigating.",
          suggested_labels: ["bug", "auth", "p1"],
        },
        { "X-Internal-Secret": VALID_SECRET }
      );

      const res = await POST(req as any);
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.comment_id).toBe(98765);
      expect(data.comment_created).toBe(true);
      expect(data.idempotent_skipped).toBe(false);
      expect(data.labels_applied).toEqual(["bug", "auth", "p1"]);

      expect(octokitSpy).toHaveBeenCalledWith(998877);
      expect(createCommentPayload).toBeDefined();
      expect(createCommentPayload.owner).toBe("acme-corp");
      expect(createCommentPayload.repo).toBe("super-app");
      expect(createCommentPayload.issue_number).toBe(42);
      expect(createCommentPayload.body).toContain(
        "Thank you for submitting this bug report. We are investigating."
      );
      expect(createCommentPayload.body).toContain(AI_FOOTER);

      expect(addLabelsPayload).toBeDefined();
      expect(addLabelsPayload.owner).toBe("acme-corp");
      expect(addLabelsPayload.repo).toBe("super-app");
      expect(addLabelsPayload.issue_number).toBe(42);
      expect(addLabelsPayload.labels).toEqual(["bug", "auth", "p1"]);

      // Task 81: successful publish must append exactly one ledger row
      expect(insertCalls).toHaveLength(1);
      expect(insertCalls[0]).toMatchObject({
        orgId: "org-uuid-1",
        repoId: "repo-uuid-1",
        actionType: "issue_triage",
        githubNumber: 42,
        githubUrl: "https://github.com/acme-corp/super-app/issues/42",
        summary: "Thank you for submitting this bug report. We are investigating.",
        status: "triaged",
      });
    });

    test("Telemetry Isolation: database logging failure still returns 200 to the Temporal worker", async () => {
      const mockOctokit = {
        rest: {
          issues: {
            listComments: mock(async () => ({ data: [] })),
            createComment: mock(async () => ({ data: { id: 555666 } })),
            addLabels: mock(async () => ({ data: [] })),
          },
        },
      };

      octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockImplementation(
        () => mockOctokit as any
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
          installation_id: 998877,
          repo_full_name: "acme-corp/super-app",
          issue_number: 42,
          initial_response: "Triage response that publishes even when telemetry fails.",
        },
        { "X-Internal-Secret": VALID_SECRET }
      );

      const res = await POST(req as any);
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.comment_id).toBe(555666);
    });

    test("Idempotency: skips creating duplicate comment if AI comment already exists", async () => {
      let createCommentCalled = false;
      stubAiActionLedger();

      const mockOctokit = {
        rest: {
          issues: {
            listComments: mock(async () => ({
              data: [
                {
                  id: 111222,
                  body: `Existing response\n\n---\n${AI_FOOTER}`,
                },
              ],
            })),
            createComment: mock(async () => {
              createCommentCalled = true;
              return { data: { id: 333444 } };
            }),
            addLabels: mock(async () => ({ data: [] })),
          },
        },
      };

      octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockImplementation(
        () => mockOctokit as any
      );

      const req = createRequest(
        {
          installation_id: 12345,
          repo_full_name: "owner/repo",
          issue_number: 7,
          initial_response: "New draft response",
          suggested_labels: ["enhancement"],
        },
        { "X-Internal-Secret": VALID_SECRET }
      );

      const res = await POST(req as any);
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.comment_id).toBe(111222);
      expect(data.comment_created).toBe(false);
      expect(data.idempotent_skipped).toBe(true);
      expect(createCommentCalled).toBe(false);

      // Task 81: idempotent skip must NOT append a duplicate ledger row
      expect(insertCalls).toHaveLength(0);
    });
  });

  describe("Task 199: Low-Quality Issue Auto-Clarification (Opt-In & Loop Prevention)", () => {
    test("The Opt-In Bypass Test: When feature is bypassed/omitted (empty initial_response), triage completes and labels are applied but createComment is NEVER called", async () => {
      let createCommentCalled = false;
      let updateIssueCalled = false;
      let addLabelsCalled = false;
      stubAiActionLedger();

      const mockOctokit = {
        rest: {
          issues: {
            listComments: mock(async () => ({ data: [] })),
            createComment: mock(async () => {
              createCommentCalled = true;
              return { data: { id: 777888 } };
            }),
            addLabels: mock(async (args: any) => {
              addLabelsCalled = true;
              return { data: args.labels };
            }),
            update: mock(async () => {
              updateIssueCalled = true;
              return { data: { state: "closed" } };
            }),
          },
        },
      };

      octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockImplementation(
        () => mockOctokit as any
      );

      // Payload from workflow when auto_request_clarification is false (omitted initial_response)
      const req = createRequest(
        {
          installation_id: 12345,
          repo_full_name: "test-org/test-repo",
          issue_number: 101,
          initial_response: "", // Bypass: No automated comment generated
          suggested_labels: ["needs-info"],
        },
        { "X-Internal-Secret": VALID_SECRET }
      );

      const res = await POST(req as any);
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.comment_created).toBe(false);
      expect(createCommentCalled).toBe(false); // Octokit createComment method is NEVER called
      expect(updateIssueCalled).toBe(false); // Issue state is NEVER altered (not closed)
      expect(addLabelsCalled).toBe(true);
      expect(data.labels_applied).toEqual(["needs-info"]);
    });

    test("The Clarification Comment Test: When opted in and issue score is low, Octokit posts polite comment requesting missing info and does NOT alter issue state", async () => {
      let createCommentPayload: any = null;
      let updateIssueCalled = false;
      stubAiActionLedger();

      const mockOctokit = {
        rest: {
          issues: {
            listComments: mock(async () => ({ data: [] })),
            createComment: mock(async (args: any) => {
              createCommentPayload = args;
              return { data: { id: 888999 } };
            }),
            addLabels: mock(async () => ({ data: ["needs-info"] })),
            update: mock(async () => {
              updateIssueCalled = true;
              return { data: {} };
            }),
          },
        },
      };

      octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockImplementation(
        () => mockOctokit as any
      );

      const clarificationBody =
        "<!-- devorbit-clarification-request -->\n" +
        "Thanks for opening this! To help our AI (and human maintainers) resolve this, " +
        "could you provide a reproduction repository or error logs?\n\n" +
        "- Step-by-step reproduction instructions\n" +
        "- Expected behavior vs actual outcome";

      const req = createRequest(
        {
          installation_id: 12345,
          repo_full_name: "test-org/test-repo",
          issue_number: 202,
          initial_response: clarificationBody,
          suggested_labels: ["needs-info"],
        },
        { "X-Internal-Secret": VALID_SECRET }
      );

      const res = await POST(req as any);
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.comment_created).toBe(true);
      expect(data.comment_id).toBe(888999);

      // Verify Octokit createComment was called with the correct issue number and body
      expect(createCommentPayload).toBeDefined();
      expect(createCommentPayload.owner).toBe("test-org");
      expect(createCommentPayload.repo).toBe("test-repo");
      expect(createCommentPayload.issue_number).toBe(202);
      expect(createCommentPayload.body).toContain(
        "To help our AI (and human maintainers) resolve this"
      );
      expect(createCommentPayload.body).toContain("reproduction repository or error logs");

      // Verify update (close) method is NEVER called; issue state is preserved
      expect(updateIssueCalled).toBe(false);
    });

    test("Loop Prevention: Ensures existing clarification request comments prevent duplicate postings on edited issues", async () => {
      let createCommentCalled = false;
      stubAiActionLedger();

      const existingClarification =
        "<!-- devorbit-clarification-request -->\n" +
        "Thanks for opening this! Could you provide reproduction steps?\n\n" +
        AI_FOOTER;

      const mockOctokit = {
        rest: {
          issues: {
            listComments: mock(async () => ({
              data: [
                {
                  id: 456789,
                  body: existingClarification,
                },
              ],
            })),
            createComment: mock(async () => {
              createCommentCalled = true;
              return { data: { id: 999111 } };
            }),
            addLabels: mock(async () => ({ data: [] })),
          },
        },
      };

      octokitSpy = spyOn(githubLib, "getInstallationOctokit").mockImplementation(
        () => mockOctokit as any
      );

      const req = createRequest(
        {
          installation_id: 12345,
          repo_full_name: "test-org/test-repo",
          issue_number: 303,
          initial_response:
            "<!-- devorbit-clarification-request -->\nThanks for opening this! Could you provide reproduction steps?",
          suggested_labels: ["needs-info"],
        },
        { "X-Internal-Secret": VALID_SECRET }
      );

      const res = await POST(req as any);
      expect(res.status).toBe(200);

      const data = await res.json();
      expect(data.success).toBe(true);
      expect(data.comment_id).toBe(456789);
      expect(data.comment_created).toBe(false);
      expect(data.idempotent_skipped).toBe(true);
      expect(createCommentCalled).toBe(false); // Loop Prevention: duplicate comment avoided
    });
  });
});
