import { describe, expect, it, beforeEach, afterEach, spyOn } from "bun:test";
import { db, readDb } from "../src/db";
import { recordRoiMetric } from "../src/lib/roi/persist";
import { getOrgRoiPrBreakdown } from "../src/lib/roi/queries";
import type { GitHubPullRequestPayload } from "../src/lib/webhooks/pull_request";

describe("Task 197: ROI persist + read path", () => {
  const mockRepoId = "c2222222-2222-2222-2222-222222222222";
  const mockOrgId = "b2222222-2222-2222-2222-222222222222";

  const mockRepo = {
    id: mockRepoId,
    orgId: mockOrgId,
    githubRepoId: "123456789",
    fullName: "acme-corp/roi-test",
    defaultBranch: "main",
    isActive: true,
  };

  const mockRun = {
    id: "d2222222-2222-2222-2222-222222222222",
    issueId: "e2222222-2222-2222-2222-222222222222",
    totalCost: "0.050000",
  };

  const mockIssue = {
    id: mockRun.issueId,
    createdAt: new Date("2026-08-01T00:00:00.000Z"),
    aiTriage: { difficulty: "easy" },
  };

  // Closed non-AI easy issue: 4 days → baseline 345600s; AI took 1 day (86400s)
  // → (345600-86400)/3600 = 72h saved.
  const baselineCohort = [
    {
      createdAt: new Date("2026-07-01T00:00:00.000Z"),
      closedAt: new Date("2026-07-05T00:00:00.000Z"),
      aiTriage: { difficulty: "easy" },
    },
  ];

  function mergedPayload(): GitHubPullRequestPayload {
    return {
      action: "closed",
      pull_request: {
        id: 999,
        number: 42,
        state: "closed",
        title: "Fix login bug",
        merged: true,
        head: { sha: "abc123" },
        created_at: "2026-08-01T00:00:00.000Z",
        merged_at: "2026-08-02T00:00:00.000Z",
      },
      repository: { id: 123456789, full_name: "acme-corp/roi-test" },
    };
  }

  function chain(result: unknown) {
    const c: any = {};
    c.from = () => c;
    c.innerJoin = () => c;
    c.leftJoin = () => c;
    c.where = () => c;
    c.orderBy = () => c;
    c.limit = () => Promise.resolve(result);
    return c;
  }

  let dbQueue: unknown[] = [];
  let readQueue: unknown[] = [];
  let insertedValues: any = null;
  let selectSpy: ReturnType<typeof spyOn>;
  let readSelectSpy: ReturnType<typeof spyOn>;
  let insertSpy: ReturnType<typeof spyOn>;

  beforeEach(() => {
    dbQueue = [];
    readQueue = [];
    insertedValues = null;
    selectSpy = spyOn(db, "select").mockImplementation((() => chain(dbQueue.shift())) as any);
    readSelectSpy = spyOn(readDb, "select").mockImplementation((() =>
      chain(readQueue.shift())) as any);
    insertSpy = spyOn(db, "insert").mockImplementation((() => ({
      values: (v: any) => {
        insertedValues = v;
        return { onConflictDoUpdate: () => Promise.resolve([]) };
      },
    })) as any);
  });

  afterEach(() => {
    selectSpy.mockRestore();
    readSelectSpy.mockRestore();
    insertSpy.mockRestore();
  });

  it("ignores non-merged actions without touching the db", async () => {
    const res = await recordRoiMetric({ ...mergedPayload(), action: "opened" } as any);
    expect(res.status).toBe("ignored");
    expect(selectSpy).not.toHaveBeenCalled();
    expect(insertSpy).not.toHaveBeenCalled();
  });

  it("ignores repos not connected to DevOrbit", async () => {
    dbQueue = [[]];
    const res = await recordRoiMetric(mergedPayload());
    expect(res.status).toBe("ignored");
    expect(insertSpy).not.toHaveBeenCalled();
  });

  it("persists cost + hours saved for a linked AI run", async () => {
    dbQueue = [[mockRepo], [mockRun], [mockIssue]];
    readQueue = [baselineCohort];
    const res = await recordRoiMetric(mergedPayload());
    expect(res.status).toBe("processed");
    expect(res.prNumber).toBe(42);
    expect(insertedValues).toMatchObject({
      repoId: mockRepoId,
      prNumber: 42,
      prTitle: "Fix login bug",
      runId: mockRun.id,
      issueId: mockIssue.id,
      aiCostUsd: "0.05",
      humanHoursSaved: "72",
    });
    expect(insertedValues.mergedAt).toBeInstanceOf(Date);
  });

  it("still records a zero-cost row when no run is linked", async () => {
    dbQueue = [[mockRepo], []];
    const res = await recordRoiMetric(mergedPayload());
    expect(res.status).toBe("processed");
    expect(insertedValues).toMatchObject({
      runId: null,
      issueId: null,
      aiCostUsd: "0.000000",
      humanHoursSaved: null,
    });
    expect(readSelectSpy).not.toHaveBeenCalled();
  });

  it("returns error on repo lookup failure", async () => {
    selectSpy.mockRestore();
    selectSpy = spyOn(db, "select").mockImplementation((() => {
      throw new Error("db down");
    }) as any);
    const res = await recordRoiMetric(mergedPayload());
    expect(res.status).toBe("error");
    expect(insertSpy).not.toHaveBeenCalled();
  });

  it("read path serves persisted rows with totals and trend", async () => {
    readQueue = [
      [
        {
          prId: "f2222222-2222-2222-2222-222222222222",
          prNumber: 42,
          prTitle: "Fix login bug",
          mergedAt: new Date("2026-08-02T00:00:00.000Z"),
          issueId: mockIssue.id,
          aiCostUsd: "0.05",
          humanHoursSaved: "72",
          repoName: "acme-corp/roi-test",
          issueCreatedAt: new Date("2026-08-01T00:00:00.000Z"),
          aiTriage: { difficulty: "easy" },
        },
      ],
      baselineCohort,
    ];
    const out = await getOrgRoiPrBreakdown({ orgId: mockOrgId });
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0]).toMatchObject({
      prNumber: 42,
      title: "Fix login bug",
      difficulty: "easy",
      hoursSaved: 72,
      costUsd: 0.05,
      hasSufficientBaseline: true,
    });
    expect(out.totalHoursSaved).toBe(72);
    expect(out.totalCost).toBe(0.05);
    expect(out.avgCostPerPr).toBe(0.05);
    expect(out.hasSufficientData).toBe(true);
    expect(out.weeklyTrend).toHaveLength(8);
  });

  it("read path returns empty breakdown when no rows exist", async () => {
    readQueue = [[]];
    const out = await getOrgRoiPrBreakdown({ orgId: mockOrgId });
    expect(out.rows).toHaveLength(0);
    expect(out.hasSufficientData).toBe(false);
  });
});
