import { describe, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  byokKeys,
  db,
  issues,
  notifications,
  orgMemberships,
  orgs,
  repos,
  runs,
  users,
} from "../src";

describe("Multi-Tenancy Cross-Tenant Isolation Integration Suite (Check 9)", () => {
  it("enforces absolute isolation between Organization A and Organization B", async () => {
    const timestamp = Date.now();

    // 1. Provision Tenant Alpha
    const [orgAlpha] = await db
      .insert(orgs)
      .values({
        name: "Tenant Alpha",
        slug: `tenant-alpha-${timestamp}`,
      })
      .returning();

    const [userAlpha] = await db
      .insert(users)
      .values({
        githubId: `gh_alpha_${timestamp}`,
        githubUsername: "alpha-dev",
        email: `alpha_${timestamp}@alpha.com`,
      })
      .returning();

    await db.insert(orgMemberships).values({
      orgId: orgAlpha.id,
      userId: userAlpha.id,
      role: "owner",
    });

    const [repoAlpha] = await db
      .insert(repos)
      .values({
        orgId: orgAlpha.id,
        githubRepoId: `repo_alpha_${timestamp}`,
        fullName: "tenant-alpha/backend",
        defaultBranch: "main",
      })
      .returning();

    const [issueAlpha] = await db
      .insert(issues)
      .values({
        repoId: repoAlpha.id,
        githubIssueId: `issue_alpha_${timestamp}`,
        githubIssueNumber: 1,
        title: "Alpha Secret Feature",
        authorGithubUsername: "alpha-dev",
      })
      .returning();

    const [runAlpha] = await db
      .insert(runs)
      .values({
        repoId: repoAlpha.id,
        issueId: issueAlpha.id,
        triggeredByUserId: userAlpha.id,
        status: "executing",
      })
      .returning();

    await db.insert(byokKeys).values({
      orgId: orgAlpha.id,
      provider: "anthropic",
      vaultSecretPath: "devorbyx/alpha/keys/anthropic",
    });

    await db.insert(notifications).values({
      userId: userAlpha.id,
      orgId: orgAlpha.id,
      type: "approval_requested",
      title: "Alpha Plan Approval",
      body: "Please approve plan for issue #1",
      relatedRunId: runAlpha.id,
    });

    // 2. Provision Tenant Beta
    const [orgBeta] = await db
      .insert(orgs)
      .values({
        name: "Tenant Beta",
        slug: `tenant-beta-${timestamp}`,
      })
      .returning();

    const [userBeta] = await db
      .insert(users)
      .values({
        githubId: `gh_beta_${timestamp}`,
        githubUsername: "beta-dev",
        email: `beta_${timestamp}@beta.com`,
      })
      .returning();

    await db.insert(orgMemberships).values({
      orgId: orgBeta.id,
      userId: userBeta.id,
      role: "owner",
    });

    const [repoBeta] = await db
      .insert(repos)
      .values({
        orgId: orgBeta.id,
        githubRepoId: `repo_beta_${timestamp}`,
        fullName: "tenant-beta/frontend",
        defaultBranch: "main",
      })
      .returning();

    // 3. Verify Isolation: Org Alpha scoped queries MUST NEVER return Tenant Beta rows
    const alphaRepos = await db.select().from(repos).where(eq(repos.orgId, orgAlpha.id));
    expect(alphaRepos.length).toBe(1);
    expect(alphaRepos[0].id).toBe(repoAlpha.id);
    expect(alphaRepos.some((r) => r.id === repoBeta.id)).toBe(false);

    // Cross-tenant issue leakage check
    const alphaIssues = await db
      .select({
        issueId: issues.id,
        repoId: issues.repoId,
        orgId: repos.orgId,
      })
      .from(issues)
      .innerJoin(repos, eq(issues.repoId, repos.id))
      .where(eq(repos.orgId, orgAlpha.id));

    expect(alphaIssues.length).toBe(1);
    expect(alphaIssues[0].issueId).toBe(issueAlpha.id);

    // Cross-tenant BYOK key leakage check
    const betaKeys = await db.select().from(byokKeys).where(eq(byokKeys.orgId, orgBeta.id));
    expect(betaKeys.length).toBe(0); // Beta has no keys yet

    // Cross-tenant notification leakage check
    const betaNotifications = await db
      .select()
      .from(notifications)
      .where(eq(notifications.orgId, orgBeta.id));
    expect(betaNotifications.length).toBe(0);

    // Relational Graph Scoping
    const alphaOrgGraph = await db.query.orgs.findFirst({
      where: eq(orgs.id, orgAlpha.id),
      with: {
        repos: {
          with: {
            issues: {
              with: {
                runs: true,
              },
            },
          },
        },
        byokKeys: true,
        notifications: true,
      },
    });

    expect(alphaOrgGraph).toBeDefined();
    expect(alphaOrgGraph?.repos.length).toBe(1);
    expect(alphaOrgGraph?.repos[0].id).toBe(repoAlpha.id);
    expect(alphaOrgGraph?.repos[0].issues[0].runs[0].id).toBe(runAlpha.id);
    expect(alphaOrgGraph?.byokKeys.length).toBe(1);
    expect(alphaOrgGraph?.notifications.length).toBe(1);

    // 4. Cleanup
    await db.delete(orgs).where(eq(orgs.id, orgAlpha.id));
    await db.delete(orgs).where(eq(orgs.id, orgBeta.id));
    await db.delete(users).where(eq(users.id, userAlpha.id));
    await db.delete(users).where(eq(users.id, userBeta.id));
  });
});
