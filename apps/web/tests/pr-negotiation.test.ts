import { describe, expect, it, mock, beforeEach } from "bun:test";

// ---- module stubs (must precede route/lib imports) ----
let selectQueue: unknown[][] = [];
const selectMock = mock(() => undefined as unknown);
const insertMock = mock(() => undefined as unknown);
const updateMock = mock(() => undefined as unknown);

mock.module("@/db", () => ({
  db: { select: selectMock, insert: insertMock, update: updateMock },
  repos: { id: "id", orgId: "org_id", githubRepoId: "github_repo_id" },
  pullRequests: { id: "id", repoId: "repo_id", prNumber: "pr_number" },
  prNegotiationQueue: {
    id: "id",
    status: "status",
    repoId: "repo_id",
    createdAt: "created_at",
    commentGithubId: "comment_github_id",
  },
  runs: { id: "id" },
  embeddings: { id: "id", repoId: "repo_id", chunkType: "chunk_type", createdAt: "created_at" },
  guardrails: { id: "id", orgId: "org_id", repoId: "repo_id", description: "description" },
}));
mock.module("@/lib/webhooks/pull_request", () => ({
  isBotAuthor: (login: string | null | undefined) => /\[bot\]$/i.test(login ?? ""),
}));
const signalMock = mock(async () => {});
mock.module("@/lib/temporal", () => ({ signalRunWorkflow: signalMock }));
mock.module("@/lib/audit-logger", () => ({ logAuditAction: mock(async () => {}) }));

import {
  handleIssueCommentEvent,
  handlePullRequestReviewCommentEvent,
} from "@/lib/webhooks/pr_comments";
import { isStandingRuleCandidate, processQueuedNegotiation } from "@/lib/pr_negotiation";

function reviewPayload(over: Record<string, unknown> = {}) {
  return {
    action: "created",
    repository: { id: 123 },
    pull_request: { number: 7 },
    comment: { id: 999, body: "please fix the null check", user: { login: "reviewer" } },
    ...over,
  };
}

describe("170: review-comment webhook gating", () => {
  beforeEach(() => {
    selectQueue = [];
    selectMock.mockClear();
    insertMock.mockClear();
    signalMock.mockClear();
    selectMock.mockImplementation(() => ({
      from: () => ({ where: () => ({ limit: async () => selectQueue.shift() ?? [] }) }),
    }));
  });

  it("ignores malformed payloads and non-created actions (no DB)", async () => {
    expect((await handlePullRequestReviewCommentEvent({ junk: 1 })).status).toBe("ignored");
    expect(
      (await handlePullRequestReviewCommentEvent(reviewPayload({ action: "deleted" }))).status
    ).toBe("ignored");
    expect(selectMock).not.toHaveBeenCalled();
  });

  it("ignores bot comments and empty bodies (no DB)", async () => {
    const bot = reviewPayload({
      comment: { id: 1, body: "auto nit here", user: { login: "bot[bot]" } },
    });
    expect((await handlePullRequestReviewCommentEvent(bot)).status).toBe("ignored");
    const empty = reviewPayload({ comment: { id: 2, body: "   ", user: { login: "human" } } });
    expect((await handlePullRequestReviewCommentEvent(empty)).status).toBe("ignored");
    expect(selectMock).not.toHaveBeenCalled();
  });

  it("ignores comments on non-DevOrbit PRs", async () => {
    selectQueue = [
      [{ id: "repo1", orgId: "org1", fullName: "a/b", isActive: true }],
      [], // no pull_requests row
    ];
    const res = await handlePullRequestReviewCommentEvent(reviewPayload());
    expect(res.status).toBe("ignored");
    expect(insertMock).not.toHaveBeenCalled();
  });

  it("queues comments on AI-assisted PRs, dedupes redelivery", async () => {
    selectQueue = [
      [{ id: "repo1", orgId: "org1", fullName: "a/b", isActive: true }],
      [{ id: "pr1", runId: "run1", isAiAssisted: true }],
    ];
    insertMock.mockReturnValue({
      values: () => ({ onConflictDoNothing: () => ({ returning: async () => [{ id: "q1" }] }) }),
    });
    const res = await handlePullRequestReviewCommentEvent(reviewPayload());
    expect(res.status).toBe("queued");
    expect(res.queueId).toBe("q1");
  });

  it("issue_comment without pull_request key stays on triage path", async () => {
    const res = await handleIssueCommentEvent({
      action: "created",
      repository: { id: 1 },
      issue: { number: 3 },
      comment: { id: 5, body: "triage me", user: { login: "human" } },
    });
    expect(res.status).toBe("ignored");
    expect(selectMock).not.toHaveBeenCalled();
  });
});

describe("172: standing-rule extraction", () => {
  it("flags prescriptive comments, passes one-off feedback", () => {
    expect(isStandingRuleCandidate("use our internal logger, not console.log")).toBe(true);
    expect(isStandingRuleCandidate("from now on always add tests for parsers")).toBe(true);
    expect(isStandingRuleCandidate("looks good, just fix the typo above")).toBe(false);
    expect(isStandingRuleCandidate("fix it")).toBe(false);
  });
});

describe("171: negotiation processor", () => {
  beforeEach(() => {
    selectQueue = [];
    selectMock.mockClear();
    updateMock.mockClear();
    signalMock.mockClear();
    selectMock.mockImplementation(() => ({
      from: () => ({ where: () => ({ limit: async () => selectQueue.shift() ?? [] }) }),
    }));
    updateMock.mockReturnValue({ set: () => ({ where: async () => {} }) });
  });

  it("steers awaiting_approval runs via edit_plan signal (gates re-run downstream)", async () => {
    selectQueue = [
      [
        {
          id: "q1",
          status: "queued",
          orgId: "o",
          repoId: "r",
          prNumber: 7,
          commentBody: "please fix the null check",
          commentAuthor: "rev",
          commentUrl: null,
          runId: "run1",
        },
      ],
      [{ id: "run1", status: "awaiting_approval" }],
    ];
    const res = await processQueuedNegotiation("q1");
    expect(res.outcome).toBe("steered");
    expect(signalMock).toHaveBeenCalledTimes(1);
    const [runId, signal] = signalMock.mock.calls[0] as unknown[];
    expect(runId).toBe("run1");
    expect(signal).toBe("edit_plan");
  });

  it("parks post-approval runs as needs_new_run instead of signaling", async () => {
    selectQueue = [
      [
        {
          id: "q2",
          status: "queued",
          orgId: "o",
          repoId: "r",
          prNumber: 7,
          commentBody: "please fix the null check",
          commentAuthor: "rev",
          commentUrl: null,
          runId: "run2",
        },
      ],
      [{ id: "run2", status: "executing" }],
    ];
    const res = await processQueuedNegotiation("q2");
    expect(res.outcome).toBe("needs_new_run");
    expect(signalMock).not.toHaveBeenCalled();
  });
});
