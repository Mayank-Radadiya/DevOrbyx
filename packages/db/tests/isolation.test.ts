import { describe, expect, it } from "bun:test";
import { eq, sql } from "drizzle-orm";
import postgres from "postgres";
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

let dbAvailableCache: boolean | null = null;

async function isDbAvailable(): Promise<boolean> {
  if (dbAvailableCache !== null) {
    return dbAvailableCache;
  }
  try {
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error("DB connection timeout")), 500)
    );
    await Promise.race([db.execute(sql`SELECT 1`), timeoutPromise]);
    dbAvailableCache = true;
    return true;
  } catch {
    dbAvailableCache = false;
    return false;
  }
}

describe("Multi-Tenancy Cross-Tenant Isolation Integration Suite (Check 9)", () => {
  it("enforces absolute isolation between Organization A and Organization B at application layer", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }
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
      createdByUserId: userAlpha.id,
    });

    await db.insert(notifications).values({
      userId: userAlpha.id,
      orgId: orgAlpha.id,
      type: "info",
      title: "Alpha Plan Review",
      message: "Please review plan for issue #1",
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

  it("enforces Row-Level Security (RLS) when app.current_org_id is set in session context", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }
    const timestamp = Date.now();
    const connStr =
      process.env.DATABASE_URL || "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx";
    const sql = postgres(connStr, { max: 1, prepare: false });

    try {
      // Ensure devorbyx_app role exists with permissions
      await sql`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'devorbyx_app') THEN
            CREATE ROLE devorbyx_app WITH LOGIN NOINHERIT;
          END IF;
          GRANT USAGE ON SCHEMA public TO devorbyx_app;
          GRANT ALL ON ALL TABLES IN SCHEMA public TO devorbyx_app;
          GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO devorbyx_app;
          GRANT ALL ON ALL ROUTINES IN SCHEMA public TO devorbyx_app;
        END $$;
      `;

      // 1. Provision two organizations
      const [org1] = await sql`
        INSERT INTO orgs (name, slug) 
        VALUES (${`RLS Org 1 ${timestamp}`}, ${`rls-org-1-${timestamp}`}) 
        RETURNING id;
      `;
      const [org2] = await sql`
        INSERT INTO orgs (name, slug) 
        VALUES (${`RLS Org 2 ${timestamp}`}, ${`rls-org-2-${timestamp}`}) 
        RETURNING id;
      `;

      const [repo1] = await sql`
        INSERT INTO repos (org_id, github_repo_id, full_name, default_branch)
        VALUES (${org1.id}, ${`gh_rls_repo1_${timestamp}`}, ${"org1/repo1"}, ${"main"})
        RETURNING id;
      `;
      const [repo2] = await sql`
        INSERT INTO repos (org_id, github_repo_id, full_name, default_branch)
        VALUES (${org2.id}, ${`gh_rls_repo2_${timestamp}`}, ${"org2/repo2"}, ${"main"})
        RETURNING id;
      `;

      // 2. Query as devorbyx_app with app.current_org_id = org1.id
      await sql.begin(async (tx) => {
        await tx`SET LOCAL ROLE devorbyx_app;`;
        await tx`SELECT set_config('app.current_org_id', ${org1.id}::text, true);`;

        // Unqualified SELECT on repos MUST only return org1's repos
        const visibleRepos = await tx`SELECT id, org_id FROM repos;`;
        expect(visibleRepos.some((r) => r.id === repo1.id)).toBe(true);
        expect(visibleRepos.some((r) => r.id === repo2.id)).toBe(false);

        // Unqualified SELECT on orgs MUST only return org1
        const visibleOrgs = await tx`SELECT id FROM orgs;`;
        expect(visibleOrgs.some((o) => o.id === org1.id)).toBe(true);
        expect(visibleOrgs.some((o) => o.id === org2.id)).toBe(false);
      });

      // 3. Query as devorbyx_app with app.current_org_id = org2.id
      await sql.begin(async (tx) => {
        await tx`SET LOCAL ROLE devorbyx_app;`;
        await tx`SELECT set_config('app.current_org_id', ${org2.id}::text, true);`;

        const visibleRepos = await tx`SELECT id, org_id FROM repos;`;
        expect(visibleRepos.some((r) => r.id === repo1.id)).toBe(false);
        expect(visibleRepos.some((r) => r.id === repo2.id)).toBe(true);
      });

      // 4. Cleanup
      await sql`DELETE FROM orgs WHERE id IN (${org1.id}, ${org2.id});`;
    } finally {
      await sql.end();
    }
  });
});
