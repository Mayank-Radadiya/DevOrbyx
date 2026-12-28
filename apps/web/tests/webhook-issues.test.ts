import { describe, expect, it, beforeEach, afterEach, spyOn } from "bun:test";
import { db } from "../src/db";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import * as rateLimiter from "../src/lib/rate-limit";
import { solvabilityHash } from "../src/lib/solvability";
import {
  extractLabelNames,
  enqueueAITriageJob,
  handleIssuesEvent,
  type GitHubIssuesPayload,
} from "../src/lib/webhooks/issues";
import * as issuesModule from "../src/lib/webhooks/issues";
import { processWebhookAsync } from "../src/lib/webhook-router";
import { mockUnavailableTemporal } from "./setup/unavailable-temporal";

mockUnavailableTemporal();

describe("Task 51: GitHub Issues Webhook Handler & State Synchronization Suite", () => {
  const mockRepoId = "c1111111-1111-1111-1111-111111111111";
  const mockGithubRepoId = "987654321";
  const mockIssueId = "d1111111-1111-1111-1111-111111111111";

  const mockActiveRepo = {
    id: mockRepoId,
    orgId: "b1111111-1111-1111-1111-111111111111",
    githubRepoId: mockGithubRepoId,
    fullName: "acme-corp/project-brain",
    defaultBranch: "main",
    isActive: true,
    aiIssueTriageEnabled: true,
    ingestionStatus: "ready" as const,
    testCommand: null,
    lintCommand: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  describe("Label Normalization (extractLabelNames)", () => {
    it("extracts clean string names from mixed object and string label arrays", () => {
      const mixedLabels = [
        { name: "bug", color: "f29513" },
        "security",
        { name: "  performance  ", description: "Speed issues" },
        "",
        "   ",
        { name: "" },
      ];

      const result = extractLabelNames(mixedLabels as any);
      expect(result).toEqual(["bug", "security", "performance"]);
    });

    it("safely handles null, undefined, or empty label arrays", () => {
      expect(extractLabelNames(null)).toEqual([]);
      expect(extractLabelNames(undefined)).toEqual([]);
      expect(extractLabelNames([])).toEqual([]);
    });

    it("enqueueAITriageJob supports both legacy string ID and full dispatch options", async () => {
      const consoleSpy = spyOn(console, "log").mockImplementation(() => {});
      await enqueueAITriageJob(mockIssueId);
      expect(consoleSpy).toHaveBeenCalled();
      consoleSpy.mockRestore();

      const options = {
        repoId: mockRepoId,
        orgId: mockActiveRepo.orgId,
        issueNumber: 42,
        title: "Test Issue",
        body: "Test body",
        issueId: mockIssueId,
      };
      await expect(enqueueAITriageJob(options)).resolves.toBeUndefined();
    });
  });

  describe("Temporal Issue Triage Workflow Dispatch (startIssueTriageWorkflow)", () => {
    it("starts IssueTriageWorkflow in test environment and returns handle", async () => {
      const { startIssueTriageWorkflow, setTemporalClient } = await import("../src/lib/temporal");
      const mockClient = {
        workflow: {
          start: async () => ({
            workflowId: `issue-triage-${mockRepoId}-42`,
            result: async () => ({
              status: "completed",
              repo_id: mockRepoId,
              org_id: mockActiveRepo.orgId,
              issue_number: 42,
            }),
          }),
        },
      } as any;
      setTemporalClient(mockClient);

      const handle = await startIssueTriageWorkflow({
        repoId: mockRepoId,
        orgId: mockActiveRepo.orgId,
        issueNumber: 42,
        title: "Bug in Auth",
        body: "Token is invalid",
        issueId: mockIssueId,
      });

      expect(handle).toBeDefined();
      expect(handle.workflowId).toBe(`issue-triage-${mockRepoId}-42`);
      const res = await handle.result();
      expect(res).toEqual(
        expect.objectContaining({
          status: "completed",
          repo_id: mockRepoId,
          org_id: mockActiveRepo.orgId,
          issue_number: 42,
        })
      );
      setTemporalClient(null);
    });
  });

  describe("Issues Event Processing & Upsert Pipeline (handleIssuesEvent)", () => {
    let selectSpy: ReturnType<typeof spyOn>;
    let insertSpy: ReturnType<typeof spyOn>;
    let triageSpy: ReturnType<typeof spyOn>;

    // In-memory issue store for testing upsert lifecycle
    let storedIssue: Record<string, unknown> | null = null;
    let nextIssueId = mockIssueId;

    beforeEach(() => {
      storedIssue = null;
      nextIssueId = mockIssueId;

      selectSpy = spyOn(db, "select").mockImplementation(((fieldsObj: any) => ({
        from: (tableObj: any) => ({
          where: () => ({
            limit: () => {
              const tableName = tableObj?.name || tableObj?._?.name;
              if (tableName === "issues" || fieldsObj?.id) {
                return Promise.resolve(storedIssue ? [storedIssue] : []);
              }
              return Promise.resolve([mockActiveRepo]);
            },
          }),
        }),
      })) as any);

      insertSpy = spyOn(db, "insert").mockImplementation((() => ({
        values: (valuesObj: Record<string, unknown>) => ({
          onConflictDoUpdate: ({ set: updateSetObj }: { set: Record<string, unknown> }) => ({
            returning: () => {
              if (storedIssue) {
                // Update existing
                storedIssue = {
                  ...storedIssue,
                  ...updateSetObj,
                  updatedAt: new Date(),
                };
              } else {
                // Insert new
                storedIssue = {
                  id: nextIssueId,
                  ...valuesObj,
                };
              }
              return Promise.resolve([storedIssue]);
            },
          }),
        }),
      })) as any);

      triageSpy = spyOn(issuesModule, "enqueueAITriageJob").mockResolvedValue();
    });

    afterEach(() => {
      selectSpy.mockRestore();
      insertSpy.mockRestore();
      triageSpy.mockRestore();
    });

    describe("AI solvability scoring", () => {
      const payload: GitHubIssuesPayload = {
        action: "opened",
        repository: { id: 987654321 },
        issue: { id: 555001, number: 42, title: "Fix login", body: "Steps", state: "open" },
      };
      const env = { ...process.env };
      const tokenBucket = rateLimiter.checkMultiRateLimit;
      const dialect = new PgDialect();
      const scoredAt = "2026-01-01T00:00:00.000Z";

      function scoreFor(title: string, body?: string) {
        return {
          score: "high",
          reasoning: "Reproduction provided",
          content_hash: solvabilityHash(title, body),
          scored_at: scoredAt,
        };
      }

      let now = 0;

      function stubFetch(respond: (...args: Parameters<typeof fetch>) => ReturnType<typeof fetch>) {
        return spyOn(globalThis, "fetch").mockImplementation(
          Object.assign(respond, { preconnect: () => undefined })
        );
      }

      function mockScoring() {
        spyOn(rateLimiter, "checkMultiRateLimit").mockImplementation((targets) =>
          tokenBucket(targets, { now })
        );
        stubFetch(async (_url, init) => {
          const { title, body } = JSON.parse(String(init?.body)) as { title: string; body: string };
          return Response.json(scoreFor(title, body));
        });
        spyOn(db, "update").mockImplementation((() => ({
          set: (score: Record<string, unknown>) => ({
            where: async (condition: SQL) => {
              const { sql, params } = dialect.sqlToQuery(condition);
              expect(sql).toContain('"issues"."id"');
              expect(sql).toContain('"issues"."title"');
              expect(sql).toContain('"issues"."body"');
              const [id, title, body] = params;
              if (
                storedIssue?.id === id &&
                storedIssue?.title === title &&
                storedIssue?.body === body
              ) {
                storedIssue = { ...storedIssue, ...score };
              }
            },
          }),
        })) as unknown as typeof db.update);
      }

      beforeEach(() => {
        now = 0;
        process.env.AI_SOLVABILITY_SCORING_ENABLED = "true";
        process.env.INTERNAL_API_SECRET = "  test-secret  ";
        process.env.DISABLE_REDIS_RATE_LIMIT = "true";
        rateLimiter.resetRateLimitStore();
        mockScoring();
      });

      afterEach(() => {
        spyOn(rateLimiter, "checkMultiRateLimit").mockRestore();
        spyOn(globalThis, "fetch").mockRestore();
        spyOn(db, "update").mockRestore();
        for (const key of [
          "AI_SOLVABILITY_SCORING_ENABLED",
          "INTERNAL_API_SECRET",
          "DISABLE_REDIS_RATE_LIMIT",
        ]) {
          if (env[key] === undefined) delete process.env[key];
          else process.env[key] = env[key];
        }
      });

      it.each([undefined, "false", "TRUE", " true "])(
        "skips scoring completely for switch value %s",
        async (value) => {
          if (value === undefined) delete process.env.AI_SOLVABILITY_SCORING_ENABLED;
          else process.env.AI_SOLVABILITY_SCORING_ENABLED = value;
          await handleIssuesEvent({ ...payload, action: "edited" });
          expect(rateLimiter.checkMultiRateLimit).not.toHaveBeenCalled();
          expect(globalThis.fetch).not.toHaveBeenCalled();
          expect(db.select).toHaveBeenCalledTimes(2);
        }
      );

      it.each([undefined, "", "   "])("fails closed for secret value %s", async (value) => {
        if (value === undefined) delete process.env.INTERNAL_API_SECRET;
        else process.env.INTERNAL_API_SECRET = value;
        await handleIssuesEvent(payload);
        expect(rateLimiter.checkMultiRateLimit).not.toHaveBeenCalled();
        expect(globalThis.fetch).not.toHaveBeenCalled();
      });

      it.each(["opened", "edited"])("persists a valid score for %s", async (action) => {
        const result = await handleIssuesEvent({ ...payload, action });
        expect(result.status).toBe("processed");
        expect(globalThis.fetch).toHaveBeenCalledWith(
          expect.stringMatching(/\/api\/internal\/issues\/solvability$/),
          expect.objectContaining({
            headers: expect.objectContaining({ "X-Internal-Secret": "test-secret" }),
            method: "POST",
          })
        );
        expect(storedIssue?.aiSolvability).toEqual(scoreFor("Fix login", "Steps"));
      });

      it("deduplicates concurrent dispatches and later deliveries of scored content", async () => {
        let release!: (response: Response) => void;
        let started!: () => void;
        const dispatched = new Promise<void>((resolve) => (started = resolve));
        stubFetch(
          () =>
            new Promise<Response>((resolve) => {
              release = resolve;
              started();
            })
        );
        const first = handleIssuesEvent(payload);
        await Promise.race([first, dispatched]);
        expect(globalThis.fetch).toHaveBeenCalledTimes(1);
        await handleIssuesEvent(payload);
        expect(globalThis.fetch).toHaveBeenCalledTimes(1);
        release(Response.json(scoreFor("Fix login", "Steps")));
        await first;
        now = 600_000;
        spyOn(globalThis, "fetch").mockClear();
        await handleIssuesEvent(payload);
        expect(globalThis.fetch).not.toHaveBeenCalled();
        expect(storedIssue?.aiSolvability).toEqual(scoreFor("Fix login", "Steps"));
      });

      it("debounces edits to unscored content for 300 seconds after dispatch", async () => {
        spyOn(globalThis, "fetch").mockRejectedValueOnce(new Error("Connection lost"));
        await handleIssuesEvent(payload);
        const edited = { ...payload, action: "edited", issue: { ...payload.issue, body: "New" } };
        now = 299_999;
        spyOn(globalThis, "fetch").mockClear();
        await handleIssuesEvent(edited);
        expect(globalThis.fetch).not.toHaveBeenCalled();
        now = 300_000;
        await handleIssuesEvent(edited);
        expect(globalThis.fetch).toHaveBeenCalledTimes(1);
      });

      it("caps scoring across issues using the shared bucket", async () => {
        for (let number = 1; number <= 6; number += 1) {
          storedIssue = null;
          nextIssueId = `d1111111-1111-1111-1111-${String(number).padStart(12, "0")}`;
          await handleIssuesEvent({ ...payload, issue: { ...payload.issue, number } });
        }
        expect(globalThis.fetch).toHaveBeenCalledTimes(5);
      });

      it("skips scoring when the shared limiter is unavailable", async () => {
        spyOn(rateLimiter, "checkMultiRateLimit").mockImplementation(tokenBucket);
        await handleIssuesEvent(payload);
        expect(globalThis.fetch).not.toHaveBeenCalled();
      });

      it("does not overwrite the score when an edit changes content during scoring", async () => {
        let release!: (response: Response) => void;
        let started!: () => void;
        const dispatched = new Promise<void>((resolve) => (started = resolve));
        stubFetch(
          () =>
            new Promise<Response>((resolve) => {
              release = resolve;
              started();
            })
        );
        const opened = handleIssuesEvent(payload);
        await Promise.race([opened, dispatched]);
        expect(globalThis.fetch).toHaveBeenCalledTimes(1);
        await handleIssuesEvent({
          ...payload,
          action: "edited",
          issue: { ...payload.issue, title: "Fix registration" },
        });
        release(Response.json(scoreFor("Fix login", "Steps")));
        await opened;
        expect(storedIssue?.title).toBe("Fix registration");
        expect(storedIssue?.aiSolvability).toBeUndefined();
      });

      it("does not persist a score for the wrong response hash", async () => {
        spyOn(globalThis, "fetch").mockResolvedValueOnce(Response.json(scoreFor("Other")));
        await handleIssuesEvent(payload);
        expect(globalThis.fetch).toHaveBeenCalledTimes(1);
        expect(db.update).not.toHaveBeenCalled();
      });

      it("keeps scoring deferred for draft intake issues", async () => {
        const result = await handleIssuesEvent({
          ...payload,
          issue: { ...payload.issue, labels: [{ name: "devorbit-intake" }] },
        });
        expect(result.triageEnqueued).toBe(false);
        expect(globalThis.fetch).not.toHaveBeenCalled();
      });
    });

    it("The Upsert Lifecycle Test: handles opened -> edited -> closed sequence idempotently and triggers triage only on opened", async () => {
      // 1. Opened payload
      const openedPayload: GitHubIssuesPayload = {
        action: "opened",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        issue: {
          id: 555001,
          number: 42,
          title: "Initial Bug Report",
          body: "Something is broken in auth",
          state: "open",
          user: { login: "octocat" },
          labels: [{ name: "bug" }],
        },
      };

      const openedResult = await handleIssuesEvent(openedPayload);

      expect(openedResult.status).toBe("processed");
      expect(openedResult.triageEnqueued).toBe(true);
      expect(openedResult.issueId).toBe(mockIssueId);
      expect(triageSpy).toHaveBeenCalledTimes(1);
      expect(triageSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          repoId: mockRepoId,
          orgId: mockActiveRepo.orgId,
          issueNumber: 42,
          title: "Initial Bug Report",
          body: "Something is broken in auth",
          issueId: mockIssueId,
        })
      );

      expect(storedIssue).toBeDefined();
      expect(storedIssue?.title).toBe("Initial Bug Report");
      expect(storedIssue?.body).toBe("Something is broken in auth");
      expect(storedIssue?.state).toBe("open");
      expect(storedIssue?.authorGithubUsername).toBe("octocat");
      expect(storedIssue?.labels).toEqual(["bug"]);

      // 2. Edited payload (typo fix / description edit)
      const editedPayload: GitHubIssuesPayload = {
        action: "edited",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        issue: {
          id: 555001,
          number: 42,
          title: "Edited Bug Report Title",
          body: "Updated detailed reproduction steps",
          state: "open",
          user: { login: "octocat" },
          labels: [{ name: "bug" }, { name: "high-priority" }],
        },
      };

      const editedResult = await handleIssuesEvent(editedPayload);

      expect(editedResult.status).toBe("processed");
      expect(editedResult.triageEnqueued).toBe(false);
      // Crucial: AI triage must NOT be re-triggered on edit
      expect(triageSpy).toHaveBeenCalledTimes(1);

      expect(storedIssue?.title).toBe("Edited Bug Report Title");
      expect(storedIssue?.body).toBe("Updated detailed reproduction steps");
      expect(storedIssue?.state).toBe("open");
      expect(storedIssue?.labels).toEqual(["bug", "high-priority"]);

      // 3. Closed payload
      const closedPayload: GitHubIssuesPayload = {
        action: "closed",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        issue: {
          id: 555001,
          number: 42,
          title: "Edited Bug Report Title",
          body: "Updated detailed reproduction steps",
          state: "closed",
          user: { login: "octocat" },
          labels: [{ name: "bug" }, { name: "high-priority" }],
        },
      };

      const closedResult = await handleIssuesEvent(closedPayload);

      expect(closedResult.status).toBe("processed");
      expect(closedResult.triageEnqueued).toBe(false);
      expect(triageSpy).toHaveBeenCalledTimes(1);

      expect(storedIssue?.state).toBe("closed");
      expect(storedIssue?.title).toBe("Edited Bug Report Title");
    });

    it("Idempotency Verification: redelivering identical 'opened' payload does NOT enqueue a duplicate AI triage job", async () => {
      const openedPayload: GitHubIssuesPayload = {
        action: "opened",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        issue: {
          id: 555099,
          number: 77,
          title: "Double Delivery Issue",
          body: "GitHub delivered this twice",
          state: "open",
          user: { login: "octocat" },
          labels: [{ name: "bug" }],
        },
      };

      // 1. Initial delivery -> enqueues triage
      const firstResult = await handleIssuesEvent(openedPayload);
      expect(firstResult.status).toBe("processed");
      expect(firstResult.triageEnqueued).toBe(true);
      expect(triageSpy).toHaveBeenCalledTimes(1);

      // 2. Redelivery of the exact same payload (At-least-once simulation) -> must NOT enqueue duplicate triage
      const secondResult = await handleIssuesEvent(openedPayload);
      expect(secondResult.status).toBe("processed");
      expect(secondResult.triageEnqueued).toBe(false);
      expect(triageSpy).toHaveBeenCalledTimes(1); // Still exactly 1, proving idempotency!
    });

    it("AI triage disabled: skips triage enqueue but still syncs the issue", async () => {
      const openedPayload: GitHubIssuesPayload = {
        action: "opened",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
          default_branch: "main",
        },
        issue: {
          id: 555100,
          number: 78,
          title: "Triage Disabled Issue",
          body: "Should sync but not triage",
          state: "open",
          user: { login: "octocat" },
          labels: [],
        },
      };

      mockActiveRepo.aiIssueTriageEnabled = false;
      const result = await handleIssuesEvent(openedPayload);
      mockActiveRepo.aiIssueTriageEnabled = true;

      expect(result.status).toBe("processed");
      expect(result.triageEnqueued).toBe(false);
      expect(triageSpy).not.toHaveBeenCalled();
      expect(storedIssue?.title).toBe("Triage Disabled Issue");
    });

    it("Edge Case: handles null or undefined issue body by falling back to empty string", async () => {
      const nullBodyPayload: GitHubIssuesPayload = {
        action: "opened",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
        },
        issue: {
          id: 555002,
          number: 43,
          title: "Issue with empty body",
          body: null,
          state: "open",
          user: { login: "ghost" },
        },
      };

      const result = await handleIssuesEvent(nullBodyPayload);

      expect(result.status).toBe("processed");
      expect(storedIssue?.body).toBe("");
    });

    it("handles reopened action and resets state to open", async () => {
      storedIssue = {
        id: mockIssueId,
        repoId: mockRepoId,
        githubIssueId: "555003",
        githubIssueNumber: 44,
        title: "Reopened Issue",
        body: "Reopening for further testing",
        state: "closed",
        authorGithubUsername: "octocat",
        labels: [],
      };

      const reopenedPayload: GitHubIssuesPayload = {
        action: "reopened",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
        },
        issue: {
          id: 555003,
          number: 44,
          title: "Reopened Issue",
          body: "Reopening for further testing",
          state: "open",
          user: { login: "octocat" },
        },
      };

      const result = await handleIssuesEvent(reopenedPayload);

      expect(result.status).toBe("processed");
      expect(result.triageEnqueued).toBe(false);
      expect(storedIssue?.state).toBe("open");
    });

    it("handles labeled and unlabeled actions cleanly", async () => {
      const labeledPayload: GitHubIssuesPayload = {
        action: "labeled",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
        },
        issue: {
          id: 555004,
          number: 45,
          title: "Issue with Labels",
          body: "Sample",
          state: "open",
          user: { login: "developer" },
          labels: [{ name: "triage-needed" }, { name: "frontend" }],
        },
      };

      const result = await handleIssuesEvent(labeledPayload);

      expect(result.status).toBe("processed");
      expect(storedIssue?.labels).toEqual(["triage-needed", "frontend"]);
    });

    it("safely ignores pull requests sent to the issues event", async () => {
      const prIssuePayload: GitHubIssuesPayload = {
        action: "opened",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
        },
        issue: {
          id: 555099,
          number: 100,
          title: "PR in issues event",
          body: "This is a PR",
          state: "open",
          pull_request: { url: "https://api.github.com/repos/acme/project-brain/pulls/100" },
        },
      };

      const result = await handleIssuesEvent(prIssuePayload);

      expect(result.status).toBe("ignored");
      expect(result.reason).toContain("pull request");
      expect(insertSpy).not.toHaveBeenCalled();
      expect(triageSpy).not.toHaveBeenCalled();
    });

    it("safely ignores unhandled actions (like unassigned, pinned, locked)", async () => {
      const unhandledActionPayload: GitHubIssuesPayload = {
        action: "unassigned",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
        },
        issue: {
          id: 555005,
          number: 46,
          title: "Unassigned Issue",
          state: "open",
        },
      };

      const result = await handleIssuesEvent(unhandledActionPayload);

      expect(result.status).toBe("ignored");
      expect(result.reason).toContain("not handled");
      expect(insertSpy).not.toHaveBeenCalled();
    });

    it("gracefully aborts when repository does not exist in our database", async () => {
      selectSpy.mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([]),
          }),
        }),
      })) as any);

      const payload: GitHubIssuesPayload = {
        action: "opened",
        repository: {
          id: 111222333,
          name: "unknown-repo",
          full_name: "acme-corp/unknown-repo",
        },
        issue: {
          id: 777001,
          number: 1,
          title: "Issue for unknown repo",
          state: "open",
        },
      };

      const result = await handleIssuesEvent(payload);

      expect(result.status).toBe("ignored");
      expect(result.reason).toContain("is not connected to DevOrbit");
      expect(insertSpy).not.toHaveBeenCalled();
      expect(triageSpy).not.toHaveBeenCalled();
    });

    it("gracefully aborts when repository is inactive", async () => {
      selectSpy.mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([{ ...mockActiveRepo, isActive: false }]),
          }),
        }),
      })) as any);

      const payload: GitHubIssuesPayload = {
        action: "opened",
        repository: {
          id: 987654321,
          name: "project-brain",
          full_name: "acme-corp/project-brain",
        },
        issue: {
          id: 555001,
          number: 42,
          title: "Issue for inactive repo",
          state: "open",
        },
      };

      const result = await handleIssuesEvent(payload);

      expect(result.status).toBe("ignored");
      expect(result.reason).toContain("is inactive");
      expect(insertSpy).not.toHaveBeenCalled();
      expect(triageSpy).not.toHaveBeenCalled();
    });

    it("safely handles invalid payload missing issue or repository objects", async () => {
      const missingIssuePayload = {
        action: "opened",
        repository: { id: 987654321 },
      } as unknown as GitHubIssuesPayload;

      const result1 = await handleIssuesEvent(missingIssuePayload);
      expect(result1.status).toBe("ignored");
      expect(result1.reason).toContain("Missing issue information");

      const missingRepoPayload = {
        action: "opened",
        issue: { id: 1, number: 1, title: "Test", state: "open" },
      } as unknown as GitHubIssuesPayload;

      const result2 = await handleIssuesEvent(missingRepoPayload);
      expect(result2.status).toBe("ignored");
      expect(result2.reason).toContain("Missing repository information");
    });

    it("Fail-Closed Security: gracefully handles database lookup and upsert errors without throwing", async () => {
      // 1. Lookup DB error
      selectSpy.mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.reject(new Error("Database connection lost")),
          }),
        }),
      })) as any);

      const payload: GitHubIssuesPayload = {
        action: "opened",
        repository: { id: 987654321 },
        issue: { id: 1, number: 1, title: "Test", state: "open" },
      };

      const lookupErrorResult = await handleIssuesEvent(payload);
      expect(lookupErrorResult.status).toBe("error");
      expect(lookupErrorResult.reason).toContain("Database error during repository lookup");

      // 2. Upsert DB error
      selectSpy.mockImplementation((() => ({
        from: () => ({
          where: () => ({
            limit: () => Promise.resolve([mockActiveRepo]),
          }),
        }),
      })) as any);

      insertSpy.mockImplementation((() => ({
        values: () => ({
          onConflictDoUpdate: () => ({
            returning: () => Promise.reject(new Error("Unique constraint timeout")),
          }),
        }),
      })) as any);

      const upsertErrorResult = await handleIssuesEvent(payload);
      expect(upsertErrorResult.status).toBe("error");
      expect(upsertErrorResult.reason).toContain("Database error during issue upsert");
    });
  });

  describe("Integration with processWebhookAsync Router", () => {
    it("dispatches issues events to handleIssuesEvent", async () => {
      const handleIssuesSpy = spyOn(issuesModule, "handleIssuesEvent").mockResolvedValue({
        status: "processed",
        repoId: mockRepoId,
        issueId: mockIssueId,
        githubIssueNumber: 42,
        action: "opened",
        triageEnqueued: true,
      });

      const issuesPayload = {
        action: "opened",
        repository: { id: 987654321, default_branch: "main" },
        issue: { id: 555001, number: 42, title: "Test issue", state: "open" },
      };

      await processWebhookAsync("issues", issuesPayload, "deliv-issues-456");

      expect(handleIssuesSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          action: "opened",
        })
      );

      handleIssuesSpy.mockRestore();
    });
  });
});
