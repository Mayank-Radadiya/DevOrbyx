import { describe, expect, test, beforeEach, afterEach, mock, spyOn } from "bun:test";
import { POST } from "@/app/api/internal/github/issues/triage/route";
import * as githubLib from "@/lib/github";
import { AI_FOOTER } from "@/lib/internal-auth";

describe("Task 65: Internal GitHub Issue Triage Publisher API (/api/internal/github/issues/triage)", () => {
  const originalEnv = { ...process.env };
  const VALID_SECRET = "devorbyx_dev_internal_api_secret_32chars_long!!";
  let octokitSpy: ReturnType<typeof spyOn> | null = null;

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
  });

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
    });

    test("Idempotency: skips creating duplicate comment if AI comment already exists", async () => {
      let createCommentCalled = false;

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
    });
  });
});
