import { afterAll, beforeAll, describe, expect, it } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { db, agentEventLogs, orgs, repos, runs, users } from "../src/db";
import {
  backfillTrend,
  calculateHoursSaved,
  getOrgRoiAnalytics,
  HOURS_SAVED_PER_RUN,
} from "../src/lib/roi-analytics";

describe("ROI analytics pure calculations", () => {
  it("multiplies completed runs by the 2.5h heuristic", () => {
    expect(HOURS_SAVED_PER_RUN).toBe(2.5);
    expect(calculateHoursSaved(4)).toBe(10);
    expect(calculateHoursSaved(1)).toBe(2.5);
  });

  it("returns 0 hours for zero, negative, or non-finite input", () => {
    expect(calculateHoursSaved(0)).toBe(0);
    expect(calculateHoursSaved(-3)).toBe(0);
    expect(calculateHoursSaved(NaN)).toBe(0);
  });

  it("backfills missing UTC days with zeros", () => {
    const start = new Date("2026-08-01T00:00:00.000Z");
    const out = backfillTrend([{ date: "2026-08-02", completed: 2, failed: 1 }], start, 3);
    expect(out).toEqual([
      { date: "2026-08-01", completed: 0, failed: 0 },
      { date: "2026-08-02", completed: 2, failed: 1 },
      { date: "2026-08-03", completed: 0, failed: 0 },
    ]);
  });
});

describe("ROI analytics tenant aggregation (integration)", () => {
  const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
  const slugA = `roi-org-a-${suffix}`;
  const slugB = `roi-org-b-${suffix}`;
  const slugEmpty = `roi-org-empty-${suffix}`;
  let orgAId = "";
  let orgBId = "";
  let orgEmptyId = "";

  async function seed(): Promise<boolean> {
    try {
      const [user] = await db
        .insert(users)
        .values({ githubId: `roi-user-${suffix}`, githubUsername: `roi-user-${suffix}` })
        .returning({ id: users.id });

      const [orgA] = await db
        .insert(orgs)
        .values({ name: "ROI Org A", slug: slugA, plan: "pro" })
        .returning({ id: orgs.id });
      const [orgB] = await db
        .insert(orgs)
        .values({ name: "ROI Org B", slug: slugB, plan: "pro" })
        .returning({ id: orgs.id });
      const [orgEmpty] = await db
        .insert(orgs)
        .values({ name: "ROI Org Empty", slug: slugEmpty, plan: "free" })
        .returning({ id: orgs.id });
      orgAId = orgA.id;
      orgBId = orgB.id;
      orgEmptyId = orgEmpty.id;

      const [repoA] = await db
        .insert(repos)
        .values({
          orgId: orgAId,
          githubRepoId: `roi-repo-a-${suffix}`,
          fullName: `roi-acme/repo-a-${suffix}`,
          defaultBranch: "main",
        })
        .returning({ id: repos.id });
      const [repoB] = await db
        .insert(repos)
        .values({
          orgId: orgBId,
          githubRepoId: `roi-repo-b-${suffix}`,
          fullName: `roi-acme/repo-b-${suffix}`,
          defaultBranch: "main",
        })
        .returning({ id: repos.id });

      // org_A: 10 runs (6 completed, 2 test_failed, 1 paused_budget_exceeded, 1 queued)
      const statusesA = [
        "completed",
        "completed",
        "completed",
        "completed",
        "completed",
        "completed",
        "test_failed",
        "test_failed",
        "paused_budget_exceeded",
        "queued",
      ] as const;
      const runIdsA: string[] = [];
      for (const status of statusesA) {
        const [run] = await db
          .insert(runs)
          .values({ repoId: repoA.id, triggeredByUserId: user.id, status })
          .returning({ id: runs.id });
        runIdsA.push(run.id);
      }
      // org_B: 5 completed runs (must never bleed into org_A metrics)
      for (let i = 0; i < 5; i++) {
        await db
          .insert(runs)
          .values({ repoId: repoB.id, triggeredByUserId: user.id, status: "completed" });
      }

      // Token spend for org_A only: $0.50 across two events
      await db.insert(agentEventLogs).values([
        {
          orgId: orgAId,
          repoId: repoA.id,
          runId: runIdsA[0],
          eventType: "llm_call",
          summaryText: "seeded cost event 1",
          costDelta: "0.300000",
        },
        {
          orgId: orgAId,
          repoId: repoA.id,
          runId: runIdsA[1],
          eventType: "llm_call",
          summaryText: "seeded cost event 2",
          costDelta: "0.200000",
        },
      ]);
      return true;
    } catch (err) {
      console.warn("[roi-analytics.test] skipping DB assertions (no database):", err);
      return false;
    }
  }

  let seeded = false;

  beforeAll(async () => {
    seeded = await seed();
  });

  afterAll(async () => {
    if (!seeded) return;
    // Reverse-FK cleanup: events -> runs -> repos -> orgs/users
    await db
      .delete(agentEventLogs)
      .where(eq(agentEventLogs.orgId, orgAId))
      .catch(() => undefined);
    const repoRows = await db
      .select({ id: repos.id })
      .from(repos)
      .where(inArray(repos.orgId, [orgAId, orgBId, orgEmptyId].filter(Boolean)))
      .catch(() => []);
    for (const r of repoRows) {
      await db
        .delete(runs)
        .where(eq(runs.repoId, r.id))
        .catch(() => undefined);
    }
    for (const r of repoRows) {
      await db
        .delete(repos)
        .where(eq(repos.id, r.id))
        .catch(() => undefined);
    }
    await db
      .delete(orgs)
      .where(inArray(orgs.id, [orgAId, orgBId, orgEmptyId].filter(Boolean)))
      .catch(() => undefined);
    await db
      .delete(users)
      .where(eq(users.githubId, `roi-user-${suffix}`))
      .catch(() => undefined);
  });

  it("counts exactly org_A runs, proving no cross-tenant bleed", async () => {
    if (!seeded) return;
    const roi = await getOrgRoiAnalytics({ orgId: orgAId, days: 30 });
    expect(roi.breakdown.total).toBe(10);
    expect(roi.breakdown.completed).toBe(6);
    expect(roi.breakdown.testFailed).toBe(2);
    expect(roi.breakdown.budgetPaused).toBe(1);
    expect(roi.isEmpty).toBe(false);
  });

  it("derives hours saved from completed runs via the heuristic", async () => {
    if (!seeded) return;
    const roi = await getOrgRoiAnalytics({ orgId: orgAId, days: 30 });
    expect(roi.hoursSaved).toBe(6 * HOURS_SAVED_PER_RUN);
  });

  it("sums token spend and burns down against the pro tier cap", async () => {
    if (!seeded) return;
    const roi = await getOrgRoiAnalytics({ orgId: orgAId, days: 30 });
    expect(roi.budget.spent).toBeCloseTo(0.5, 6);
    expect(roi.budget.cap).toBe(50);
    expect(roi.budget.percentUsed).toBeCloseTo(1, 6);
  });

  it("surfaces recent failures without crashing on empty orgs", async () => {
    if (!seeded) return;
    const roi = await getOrgRoiAnalytics({ orgId: orgAId, days: 30 });
    expect(roi.recentFailures).toHaveLength(3);
    expect(roi.trend).toHaveLength(30);
    const completedAcrossTrend = roi.trend.reduce((acc, p) => acc + p.completed, 0);
    expect(completedAcrossTrend).toBe(6);

    const empty = await getOrgRoiAnalytics({ orgId: orgEmptyId, days: 30 });
    expect(empty.isEmpty).toBe(true);
    expect(empty.breakdown.total).toBe(0);
    expect(empty.hoursSaved).toBe(0);
    expect(empty.recentFailures).toEqual([]);
  });

  it("fails closed on invalid org ids", async () => {
    const roi = await getOrgRoiAnalytics({ orgId: "not-a-uuid", days: 30 });
    expect(roi.isEmpty).toBe(true);
    expect(roi.breakdown.total).toBe(0);
  });
});
