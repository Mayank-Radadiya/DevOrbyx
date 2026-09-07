import { describe, expect, it, afterEach, spyOn } from "bun:test";
import { NextRequest } from "next/server";
import { GET as getStatsHandler } from "../src/app/api/users/[userId]/stats/route";
import * as authUtils from "../src/lib/auth-utils";
import { db, users, orgs, repos, issues, runs, pullRequests, orgMemberships } from "@/db";
import { inArray } from "drizzle-orm";

describe("Task 191: Contributor Stats Data Model & API (/api/users/:userId/stats)", () => {
  const spies: ReturnType<typeof spyOn>[] = [];
  const trackedSpyOn: typeof spyOn = (obj: any, key: any) => {
    const mock = spyOn(obj, key);
    spies.push(mock);
    return mock;
  };

  const createdUserIds: string[] = [];
  const createdOrgIds: string[] = [];
  const createdRepoIds: string[] = [];

  afterEach(() => {
    for (const s of spies) s.mockRestore();
    spies.length = 0;
  });

  // Cleanup inserted test entities
  afterEach(async () => {
    try {
      if (createdRepoIds.length > 0) {
        await db.delete(pullRequests).where(inArray(pullRequests.repoId, createdRepoIds));
        await db.delete(runs).where(inArray(runs.repoId, createdRepoIds));
        await db.delete(issues).where(inArray(issues.repoId, createdRepoIds));
        await db.delete(repos).where(inArray(repos.id, createdRepoIds));
      }
      if (createdOrgIds.length > 0) {
        await db.delete(orgMemberships).where(inArray(orgMemberships.orgId, createdOrgIds));
        await db.delete(orgs).where(inArray(orgs.id, createdOrgIds));
      }
      if (createdUserIds.length > 0) {
        await db.delete(users).where(inArray(users.id, createdUserIds));
      }
    } catch {
      // Best-effort cleanup
    }
    createdUserIds.length = 0;
    createdOrgIds.length = 0;
    createdRepoIds.length = 0;
  });

  it("Zero-State User: returns 200 OK with zero counts for non-existent or 0-activity user", async () => {
    // 1. Unrecognized UUID
    const nonExistentUuid = "00000000-0000-0000-0000-000000000000";
    const req1 = new NextRequest(`http://localhost:3000/api/users/${nonExistentUuid}/stats`);
    const res1 = await getStatsHandler(req1, {
      params: Promise.resolve({ userId: nonExistentUuid }),
    });

    expect(res1.status).toBe(200);
    const data1 = await res1.json();
    expect(data1).toEqual({
      issues_solved: 0,
      prs_merged_total: 0,
      prs_merged_ai: 0,
      runs_triggered: 0,
    });

    // 2. Non-UUID invalid string
    const req2 = new NextRequest("http://localhost:3000/api/users/not-a-valid-uuid/stats");
    const res2 = await getStatsHandler(req2, {
      params: Promise.resolve({ userId: "not-a-valid-uuid" }),
    });

    expect(res2.status).toBe(200);
    const data2 = await res2.json();
    expect(data2).toEqual({
      issues_solved: 0,
      prs_merged_total: 0,
      prs_merged_ai: 0,
      runs_triggered: 0,
    });

    // 3. Registered user with 0 activity
    const [zeroUser] = await db
      .insert(users)
      .values({
        email: `zero-user-${Date.now()}@example.com`,
        githubUsername: `zero-user-${Date.now()}`,
        githubId: `gh-zero-${Date.now()}`,
      })
      .returning();
    createdUserIds.push(zeroUser.id);

    const req3 = new NextRequest(`http://localhost:3000/api/users/${zeroUser.id}/stats`);
    const res3 = await getStatsHandler(req3, { params: Promise.resolve({ userId: zeroUser.id }) });

    expect(res3.status).toBe(200);
    const data3 = await res3.json();
    expect(data3).toEqual({
      issues_solved: 0,
      prs_merged_total: 0,
      prs_merged_ai: 0,
      runs_triggered: 0,
    });
  });

  it("Factual Aggregation Test: 2 manual merged PRs + 3 AI-assisted runs approved = 5 total, 3 AI", async () => {
    // Target user
    const [user] = await db
      .insert(users)
      .values({
        email: `contributor-${Date.now()}@example.com`,
        githubUsername: `contrib-${Date.now()}`,
        githubId: `gh-contrib-${Date.now()}`,
      })
      .returning();
    createdUserIds.push(user.id);

    // Organization and Public Repo
    const [org] = await db
      .insert(orgs)
      .values({
        name: `Test Org ${Date.now()}`,
        slug: `test-org-${Date.now()}`,
      })
      .returning();
    createdOrgIds.push(org.id);

    const [repo] = await db
      .insert(repos)
      .values({
        orgId: org.id,
        fullName: `test-org/repo-${Date.now()}`,
        githubRepoId: `gh-repo-${Date.now()}`,
        defaultBranch: "main",
        isPrivate: false,
      })
      .returning();
    createdRepoIds.push(repo.id);

    // 1. Two manual merged PRs authored by this user
    await db.insert(pullRequests).values([
      {
        repoId: repo.id,
        prNumber: 101,
        title: "Manual PR 1",
        state: "closed",
        merged: true,
        mergedAt: new Date(),
        closedAt: new Date(),
        authorUserId: user.id,
        authorGithubUsername: user.githubUsername,
        isAiAssisted: false,
      },
      {
        repoId: repo.id,
        prNumber: 102,
        title: "Manual PR 2",
        state: "closed",
        merged: true,
        mergedAt: new Date(),
        closedAt: new Date(),
        authorUserId: user.id,
        authorGithubUsername: user.githubUsername,
        isAiAssisted: false,
      },
    ]);

    // Another user or bot who triggered the runs
    const [botUser] = await db
      .insert(users)
      .values({
        email: `bot-${Date.now()}@example.com`,
        githubUsername: `devorbit-bot-${Date.now()}`,
        githubId: `gh-bot-${Date.now()}`,
      })
      .returning();
    createdUserIds.push(botUser.id);

    // 2. Three AI runs approved by this user that resulted in merged PRs
    for (let i = 1; i <= 3; i++) {
      const prNum = 200 + i;
      const [run] = await db
        .insert(runs)
        .values({
          repoId: repo.id,
          status: "completed",
          triggeredByUserId: botUser.id,
          approvedByUserId: user.id,
          prNumber: prNum,
        })
        .returning();

      await db.insert(pullRequests).values({
        repoId: repo.id,
        prNumber: prNum,
        title: `AI Assisted PR ${i}`,
        state: "closed",
        merged: true,
        mergedAt: new Date(),
        closedAt: new Date(),
        authorGithubUsername: "devorbit[bot]",
        runId: run.id,
        isAiAssisted: true,
      });
    }

    const req = new NextRequest(`http://localhost:3000/api/users/${user.id}/stats`);
    const res = await getStatsHandler(req, { params: Promise.resolve({ userId: user.id }) });

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.prs_merged_total).toBe(5);
    expect(data.prs_merged_ai).toBe(3);
  });

  it("Issues Solved: accurately counts closed issues assigned to user or linked to user PRs", async () => {
    const [user] = await db
      .insert(users)
      .values({
        email: `solver-${Date.now()}@example.com`,
        githubUsername: `solver-${Date.now()}`,
        githubId: `gh-solver-${Date.now()}`,
      })
      .returning();
    createdUserIds.push(user.id);

    const [org] = await db
      .insert(orgs)
      .values({
        name: `Solver Org ${Date.now()}`,
        slug: `solver-org-${Date.now()}`,
      })
      .returning();
    createdOrgIds.push(org.id);

    const [repo] = await db
      .insert(repos)
      .values({
        orgId: org.id,
        fullName: `solver-org/solver-repo-${Date.now()}`,
        githubRepoId: `gh-solver-repo-${Date.now()}`,
        defaultBranch: "main",
        isPrivate: false,
      })
      .returning();
    createdRepoIds.push(repo.id);

    // Issue 1: Closed issue assigned via assigneeUserId
    await db.insert(issues).values({
      repoId: repo.id,
      githubIssueId: `gh-iss-1-${Date.now()}`,
      githubIssueNumber: 1,
      title: "Solved issue 1",
      state: "closed",
      closedAt: new Date(),
      authorGithubUsername: "someone",
      assigneeUserId: user.id,
      assigneeGithubUsername: user.githubUsername,
    });

    // Issue 2: Closed issue assigned via assigneeGithubUsername only
    await db.insert(issues).values({
      repoId: repo.id,
      githubIssueId: `gh-iss-2-${Date.now()}`,
      githubIssueNumber: 2,
      title: "Solved issue 2",
      state: "closed",
      closedAt: new Date(),
      authorGithubUsername: "someone",
      assigneeGithubUsername: user.githubUsername,
    });

    // Issue 3: Closed issue linked to a PR authored by this user
    const [issue3] = await db
      .insert(issues)
      .values({
        repoId: repo.id,
        githubIssueId: `gh-iss-3-${Date.now()}`,
        githubIssueNumber: 3,
        title: "Solved issue 3 via PR",
        state: "closed",
        closedAt: new Date(),
        authorGithubUsername: "someone",
      })
      .returning();

    await db.insert(pullRequests).values({
      repoId: repo.id,
      prNumber: 301,
      title: "Fix issue 3",
      state: "closed",
      merged: true,
      mergedAt: new Date(),
      authorUserId: user.id,
      authorGithubUsername: user.githubUsername,
      issueId: issue3.id,
    });

    // Issue 4: OPEN issue assigned to this user (must NOT count as solved)
    await db.insert(issues).values({
      repoId: repo.id,
      githubIssueId: `gh-iss-4-${Date.now()}`,
      githubIssueNumber: 4,
      title: "Open issue assigned to user",
      state: "open",
      authorGithubUsername: "someone",
      assigneeUserId: user.id,
    });

    // Issue 5: Closed issue NOT assigned and NOT linked to user (must NOT count)
    await db.insert(issues).values({
      repoId: repo.id,
      githubIssueId: `gh-iss-5-${Date.now()}`,
      githubIssueNumber: 5,
      title: "Unrelated closed issue",
      state: "closed",
      closedAt: new Date(),
      authorGithubUsername: "someone",
    });

    const req = new NextRequest(`http://localhost:3000/api/users/${user.id}/stats`);
    const res = await getStatsHandler(req, { params: Promise.resolve({ userId: user.id }) });

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.issues_solved).toBe(3);
  });

  it("Runs Triggered: accurately counts DevOrbit runs initiated by the user", async () => {
    const [user] = await db
      .insert(users)
      .values({
        email: `runner-${Date.now()}@example.com`,
        githubUsername: `runner-${Date.now()}`,
        githubId: `gh-runner-${Date.now()}`,
      })
      .returning();
    createdUserIds.push(user.id);

    const [otherUser] = await db
      .insert(users)
      .values({
        email: `other-runner-${Date.now()}@example.com`,
        githubUsername: `other-runner-${Date.now()}`,
        githubId: `gh-other-${Date.now()}`,
      })
      .returning();
    createdUserIds.push(otherUser.id);

    const [org] = await db
      .insert(orgs)
      .values({
        name: `Runner Org ${Date.now()}`,
        slug: `runner-org-${Date.now()}`,
      })
      .returning();
    createdOrgIds.push(org.id);

    const [repo] = await db
      .insert(repos)
      .values({
        orgId: org.id,
        fullName: `runner-org/runner-repo-${Date.now()}`,
        githubRepoId: `gh-runner-repo-${Date.now()}`,
        defaultBranch: "main",
        isPrivate: false,
      })
      .returning();
    createdRepoIds.push(repo.id);

    // 4 runs triggered by user
    for (let i = 1; i <= 4; i++) {
      await db.insert(runs).values({
        repoId: repo.id,
        status: "completed",
        triggeredByUserId: user.id,
      });
    }

    // 2 runs triggered by someone else (one approved by user)
    await db.insert(runs).values([
      {
        repoId: repo.id,
        status: "completed",
        triggeredByUserId: otherUser.id,
        approvedByUserId: user.id,
      },
      {
        repoId: repo.id,
        status: "completed",
        triggeredByUserId: otherUser.id,
      },
    ]);

    const req = new NextRequest(`http://localhost:3000/api/users/${user.id}/stats`);
    const res = await getStatsHandler(req, { params: Promise.resolve({ userId: user.id }) });

    expect(res.status).toBe(200);
    const data = await res.json();
    expect(data.runs_triggered).toBe(4);
  });

  it("Data Visibility & Governance: filters private repository data based on requester authorization", async () => {
    // Target user whose stats we are viewing
    const [targetUser] = await db
      .insert(users)
      .values({
        email: `target-${Date.now()}@example.com`,
        githubUsername: `target-${Date.now()}`,
        githubId: `gh-target-${Date.now()}`,
      })
      .returning();
    createdUserIds.push(targetUser.id);

    // Requester A: Org member
    const [memberUser] = await db
      .insert(users)
      .values({
        email: `member-${Date.now()}@example.com`,
        githubUsername: `member-${Date.now()}`,
        githubId: `gh-member-${Date.now()}`,
      })
      .returning();
    createdUserIds.push(memberUser.id);

    // Requester B: Outside non-member
    const [outsideUser] = await db
      .insert(users)
      .values({
        email: `outsider-${Date.now()}@example.com`,
        githubUsername: `outsider-${Date.now()}`,
        githubId: `gh-outsider-${Date.now()}`,
      })
      .returning();
    createdUserIds.push(outsideUser.id);

    // Requester C: Super admin
    const [adminUser] = await db
      .insert(users)
      .values({
        email: `admin-${Date.now()}@example.com`,
        githubUsername: `admin-${Date.now()}`,
        githubId: `gh-admin-${Date.now()}`,
        isSuperAdmin: true,
      })
      .returning();
    createdUserIds.push(adminUser.id);

    // Organization
    const [org] = await db
      .insert(orgs)
      .values({
        name: `Gov Org ${Date.now()}`,
        slug: `gov-org-${Date.now()}`,
      })
      .returning();
    createdOrgIds.push(org.id);

    // Add memberUser to org
    await db.insert(orgMemberships).values({
      orgId: org.id,
      userId: memberUser.id,
      role: "contributor",
    });

    // Public Repo
    const [publicRepo] = await db
      .insert(repos)
      .values({
        orgId: org.id,
        fullName: `gov-org/public-repo-${Date.now()}`,
        githubRepoId: `gh-pub-${Date.now()}`,
        defaultBranch: "main",
        isPrivate: false,
      })
      .returning();
    createdRepoIds.push(publicRepo.id);

    // Private Repo
    const [privateRepo] = await db
      .insert(repos)
      .values({
        orgId: org.id,
        fullName: `gov-org/private-repo-${Date.now()}`,
        githubRepoId: `gh-priv-${Date.now()}`,
        defaultBranch: "main",
        isPrivate: true,
      })
      .returning();
    createdRepoIds.push(privateRepo.id);

    // 1 PR in public repo authored by targetUser
    await db.insert(pullRequests).values({
      repoId: publicRepo.id,
      prNumber: 1,
      title: "Public PR",
      state: "closed",
      merged: true,
      mergedAt: new Date(),
      authorUserId: targetUser.id,
      authorGithubUsername: targetUser.githubUsername,
    });

    // 1 PR in private repo authored by targetUser
    await db.insert(pullRequests).values({
      repoId: privateRepo.id,
      prNumber: 2,
      title: "Private PR",
      state: "closed",
      merged: true,
      mergedAt: new Date(),
      authorUserId: targetUser.id,
      authorGithubUsername: targetUser.githubUsername,
    });

    // 1 Run in public repo
    await db.insert(runs).values({
      repoId: publicRepo.id,
      status: "completed",
      triggeredByUserId: targetUser.id,
    });

    // 1 Run in private repo
    await db.insert(runs).values({
      repoId: privateRepo.id,
      status: "completed",
      triggeredByUserId: targetUser.id,
    });

    // Case 1: Unauthenticated request -> sees only public repo (1 PR, 1 Run)
    trackedSpyOn(authUtils, "getServerSession").mockResolvedValue(null);
    const reqUnauth = new NextRequest(`http://localhost:3000/api/users/${targetUser.id}/stats`);
    const resUnauth = await getStatsHandler(reqUnauth, {
      params: Promise.resolve({ userId: targetUser.id }),
    });
    const dataUnauth = await resUnauth.json();
    expect(dataUnauth.prs_merged_total).toBe(1);
    expect(dataUnauth.runs_triggered).toBe(1);

    // Case 2: Outsider authenticated user -> sees only public repo (1 PR, 1 Run)
    trackedSpyOn(authUtils, "getServerSession").mockResolvedValue({
      user: { id: outsideUser.id } as any,
      session: { id: "sess-out" } as any,
    });
    const reqOut = new NextRequest(`http://localhost:3000/api/users/${targetUser.id}/stats`);
    const resOut = await getStatsHandler(reqOut, {
      params: Promise.resolve({ userId: targetUser.id }),
    });
    const dataOut = await resOut.json();
    expect(dataOut.prs_merged_total).toBe(1);
    expect(dataOut.runs_triggered).toBe(1);

    // Case 3: Org member authenticated user -> sees public AND private (2 PRs, 2 Runs)
    trackedSpyOn(authUtils, "getServerSession").mockResolvedValue({
      user: { id: memberUser.id } as any,
      session: { id: "sess-member" } as any,
    });
    const reqMember = new NextRequest(`http://localhost:3000/api/users/${targetUser.id}/stats`);
    const resMember = await getStatsHandler(reqMember, {
      params: Promise.resolve({ userId: targetUser.id }),
    });
    const dataMember = await resMember.json();
    expect(dataMember.prs_merged_total).toBe(2);
    expect(dataMember.runs_triggered).toBe(2);

    // Case 4: Super admin -> sees public AND private (2 PRs, 2 Runs)
    trackedSpyOn(authUtils, "getServerSession").mockResolvedValue({
      user: { id: adminUser.id } as any,
      session: { id: "sess-admin" } as any,
    });
    const reqAdmin = new NextRequest(`http://localhost:3000/api/users/${targetUser.id}/stats`);
    const resAdmin = await getStatsHandler(reqAdmin, {
      params: Promise.resolve({ userId: targetUser.id }),
    });
    const dataAdmin = await resAdmin.json();
    expect(dataAdmin.prs_merged_total).toBe(2);
    expect(dataAdmin.runs_triggered).toBe(2);
  });

  it("Strictly Factual Only: returns strictly raw numerical counts with no arbitrary grades or composite scores", async () => {
    const nonExistentUuid = "11111111-2222-3333-4444-555555555555";
    const req = new NextRequest(`http://localhost:3000/api/users/${nonExistentUuid}/stats`);
    const res = await getStatsHandler(req, {
      params: Promise.resolve({ userId: nonExistentUuid }),
    });

    expect(res.status).toBe(200);
    const data = await res.json();
    const keys = Object.keys(data).sort();
    expect(keys).toEqual(["issues_solved", "prs_merged_ai", "prs_merged_total", "runs_triggered"]);

    for (const val of Object.values(data)) {
      expect(typeof val).toBe("number");
      expect(Number.isInteger(val)).toBe(true);
      expect((val as number) >= 0).toBe(true);
    }

    // Ensure no subjective scores are present
    expect(data.grade).toBeUndefined();
    expect(data.rank).toBeUndefined();
    expect(data.level).toBeUndefined();
    expect(data.score).toBeUndefined();
  });
});
