import { describe, expect, it } from "bun:test";
import { eq, getTableColumns, sql } from "drizzle-orm";
import { db, schema } from "../src/db";
import {
  issueStateEnum,
  issues,
  orgMemberships,
  orgRoleEnum,
  orgs,
  repoIngestionStatusEnum,
  repos,
  users,
} from "../src/db/schema";

async function isDbAvailable(): Promise<boolean> {
  try {
    await db.execute(sql`SELECT 1`);
    return true;
  } catch {
    return false;
  }
}

describe("@devorbyx/web db schema suite", () => {
  it("exports valid db client and schema", () => {
    expect(db).toBeDefined();
    expect(schema).toBeDefined();
    expect(schema.orgs).toBeDefined();
    expect(schema.users).toBeDefined();
    expect(schema.orgRoleEnum).toBeDefined();
    expect(schema.orgMemberships).toBeDefined();
    expect(orgRoleEnum.enumValues).toEqual(["owner", "maintainer", "contributor", "viewer"]);
    expect(schema.repoIngestionStatusEnum).toBeDefined();
    expect(schema.repos).toBeDefined();
    expect(repoIngestionStatusEnum.enumValues).toEqual(["pending", "indexing", "ready", "error"]);
    expect(schema.issueStateEnum).toBeDefined();
    expect(schema.issues).toBeDefined();
    expect(issueStateEnum.enumValues).toEqual(["open", "closed"]);
  });

  it("defines issues table with expected columns and configuration", () => {
    const columns = getTableColumns(issues);

    expect(columns.id).toBeDefined();
    expect(columns.repoId).toBeDefined();
    expect(columns.githubIssueId).toBeDefined();
    expect(columns.githubIssueNumber).toBeDefined();
    expect(columns.title).toBeDefined();
    expect(columns.body).toBeDefined();
    expect(columns.state).toBeDefined();
    expect(columns.authorGithubUsername).toBeDefined();
    expect(columns.labels).toBeDefined();
    expect(columns.aiTriage).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.repoId.notNull).toBe(true);
    expect(columns.githubIssueId.notNull).toBe(true);
    expect(columns.githubIssueNumber.notNull).toBe(true);
    expect(columns.title.notNull).toBe(true);
    expect(columns.body.notNull).toBe(false);
    expect(columns.state.notNull).toBe(true);
    expect(columns.state.default).toBe("open");
    expect(columns.authorGithubUsername.notNull).toBe(true);
    expect(columns.labels.notNull).toBe(true);
    expect(columns.aiTriage.notNull).toBe(false);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);
  });

  it("defines repos table with expected columns and configuration", () => {
    const columns = getTableColumns(repos);

    expect(columns.id).toBeDefined();
    expect(columns.orgId).toBeDefined();
    expect(columns.githubRepoId).toBeDefined();
    expect(columns.fullName).toBeDefined();
    expect(columns.defaultBranch).toBeDefined();
    expect(columns.isActive).toBeDefined();
    expect(columns.ingestionStatus).toBeDefined();
    expect(columns.testCommand).toBeDefined();
    expect(columns.lintCommand).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.orgId.notNull).toBe(true);
    expect(columns.githubRepoId.notNull).toBe(true);
    expect(columns.githubRepoId.isUnique).toBe(true);
    expect(columns.fullName.notNull).toBe(true);
    expect(columns.defaultBranch.notNull).toBe(true);
    expect(columns.isActive.notNull).toBe(true);
    expect(columns.isActive.default).toBe(true);
    expect(columns.ingestionStatus.notNull).toBe(true);
    expect(columns.ingestionStatus.default).toBe("pending");
    expect(columns.testCommand.notNull).toBe(false);
    expect(columns.lintCommand.notNull).toBe(false);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);
  });

  it("defines orgs table with expected columns and configuration", () => {
    const columns = getTableColumns(orgs);

    expect(columns.id).toBeDefined();
    expect(columns.name).toBeDefined();
    expect(columns.slug).toBeDefined();
    expect(columns.githubInstallationId).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.name.notNull).toBe(true);
    expect(columns.slug.notNull).toBe(true);
    expect(columns.slug.isUnique).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);
  });

  it("defines users table with expected columns and configuration", () => {
    const columns = getTableColumns(users);

    expect(columns.id).toBeDefined();
    expect(columns.githubId).toBeDefined();
    expect(columns.githubUsername).toBeDefined();
    expect(columns.email).toBeDefined();
    expect(columns.avatarUrl).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.githubId.notNull).toBe(true);
    expect(columns.githubId.isUnique).toBe(true);
    expect(columns.githubUsername.notNull).toBe(true);
    expect(columns.email.notNull).toBe(true);
    expect(columns.avatarUrl.notNull).toBe(false);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);
  });

  it("defines org_memberships table with expected columns and configuration", () => {
    const columns = getTableColumns(orgMemberships);

    expect(columns.id).toBeDefined();
    expect(columns.orgId).toBeDefined();
    expect(columns.userId).toBeDefined();
    expect(columns.role).toBeDefined();
    expect(columns.createdAt).toBeDefined();
    expect(columns.updatedAt).toBeDefined();

    expect(columns.id.primary).toBe(true);
    expect(columns.orgId.notNull).toBe(true);
    expect(columns.userId.notNull).toBe(true);
    expect(columns.role.notNull).toBe(true);
    expect(columns.createdAt.notNull).toBe(true);
    expect(columns.updatedAt.notNull).toBe(true);
  });

  it("enforces unique constraint on users.github_id in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const testGithubId = `test_gh_${Date.now()}`;

    // Insert first user
    const [insertedUser] = await db
      .insert(users)
      .values({
        githubId: testGithubId,
        githubUsername: "octocat",
        email: "octocat@github.com",
        avatarUrl: "https://avatars.githubusercontent.com/u/583231",
      })
      .returning();

    expect(insertedUser).toBeDefined();
    expect(insertedUser.id).toBeDefined();
    expect(insertedUser.githubId).toBe(testGithubId);
    expect(insertedUser.createdAt).toBeInstanceOf(Date);
    expect(insertedUser.updatedAt).toBeInstanceOf(Date);

    // Attempt second insert with duplicate githubId — must fail due to unique constraint
    let duplicateFailed = false;
    try {
      await db.insert(users).values({
        githubId: testGithubId,
        githubUsername: "different_octocat",
        email: "different@github.com",
      });
    } catch (err: unknown) {
      duplicateFailed = true;
      const errorStr =
        String((err as { cause?: { message?: string } })?.cause?.message || "") +
        " " +
        String((err as Error)?.message || "");
      expect(errorStr).toMatch(
        /duplicate key value violates unique constraint|users_github_id_unique/i
      );
    }

    expect(duplicateFailed).toBe(true);

    // Clean up
    await db.delete(users).where(eq(users.githubId, testGithubId));
  });

  it("enforces compound unique constraint on org_memberships(org_id, user_id) and cascades delete", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-org-rbac-${timestamp}`;
    const testGithubId = `test_user_rbac_${timestamp}`;

    // 1. Create dummy org
    const [createdOrg] = await db
      .insert(orgs)
      .values({
        name: "Test RBAC Org",
        slug: testSlug,
      })
      .returning();
    expect(createdOrg).toBeDefined();

    // 2. Create dummy user
    const [createdUser] = await db
      .insert(users)
      .values({
        githubId: testGithubId,
        githubUsername: "rbac_user",
        email: "rbac@devorbyx.io",
      })
      .returning();
    expect(createdUser).toBeDefined();

    // 3. Insert membership with role 'owner'
    const [membership] = await db
      .insert(orgMemberships)
      .values({
        orgId: createdOrg.id,
        userId: createdUser.id,
        role: "owner",
      })
      .returning();
    expect(membership).toBeDefined();
    expect(membership.role).toBe("owner");
    expect(membership.orgId).toBe(createdOrg.id);
    expect(membership.userId).toBe(createdUser.id);

    // 4. Attempt second insert with same (orgId, userId) with different role — must fail
    let duplicateMembershipFailed = false;
    try {
      await db.insert(orgMemberships).values({
        orgId: createdOrg.id,
        userId: createdUser.id,
        role: "maintainer",
      });
    } catch (err: unknown) {
      duplicateMembershipFailed = true;
      const errorStr =
        String((err as { cause?: { message?: string } })?.cause?.message || "") +
        " " +
        String((err as Error)?.message || "");
      expect(errorStr).toMatch(
        /duplicate key value violates unique constraint|org_memberships_org_id_user_id_unique/i
      );
    }
    expect(duplicateMembershipFailed).toBe(true);

    // 5. Test cascade delete: deleting user should automatically delete the membership
    await db.delete(users).where(eq(users.id, createdUser.id));

    const remainingMemberships = await db
      .select()
      .from(orgMemberships)
      .where(eq(orgMemberships.orgId, createdOrg.id));
    expect(remainingMemberships.length).toBe(0);

    // 6. Clean up org
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));
  });

  it("enforces unique constraint on repos.github_repo_id and respects defaults in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-repo-org-${timestamp}`;
    const testGithubRepoId = `gh_repo_${timestamp}`;

    // 1. Create parent org
    const [createdOrg] = await db
      .insert(orgs)
      .values({
        name: "Test Repo Org",
        slug: testSlug,
      })
      .returning();
    expect(createdOrg).toBeDefined();

    // 2. Insert repository with default values
    const [createdRepo] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: testGithubRepoId,
        fullName: "devorbyx/test-repo",
        defaultBranch: "main",
      })
      .returning();

    expect(createdRepo).toBeDefined();
    expect(createdRepo.id).toBeDefined();
    expect(createdRepo.orgId).toBe(createdOrg.id);
    expect(createdRepo.githubRepoId).toBe(testGithubRepoId);
    expect(createdRepo.fullName).toBe("devorbyx/test-repo");
    expect(createdRepo.defaultBranch).toBe("main");
    expect(createdRepo.isActive).toBe(true);
    expect(createdRepo.ingestionStatus).toBe("pending");
    expect(createdRepo.testCommand).toBeNull();
    expect(createdRepo.lintCommand).toBeNull();
    expect(createdRepo.createdAt).toBeInstanceOf(Date);
    expect(createdRepo.updatedAt).toBeInstanceOf(Date);

    // 3. The Constraint Test: Attempt to insert second repo with same githubRepoId but different full_name
    let duplicateRepoFailed = false;
    try {
      await db.insert(repos).values({
        orgId: createdOrg.id,
        githubRepoId: testGithubRepoId,
        fullName: "devorbyx/another-repo-name",
        defaultBranch: "main",
      });
    } catch (err: unknown) {
      duplicateRepoFailed = true;
      const errorStr =
        String((err as { cause?: { message?: string } })?.cause?.message || "") +
        " " +
        String((err as Error)?.message || "");
      expect(errorStr).toMatch(
        /duplicate key value violates unique constraint|repos_github_repo_id_unique/i
      );
    }
    expect(duplicateRepoFailed).toBe(true);

    // 4. Test cascading delete: deleting parent org should delete the repository
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));

    const remainingRepos = await db.select().from(repos).where(eq(repos.id, createdRepo.id));
    expect(remainingRepos.length).toBe(0);
  });

  it("supports custom commands and ingestion status updates in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-repo-custom-${timestamp}`;
    const testGithubRepoId = `gh_repo_custom_${timestamp}`;

    // 1. Create parent org
    const [createdOrg] = await db
      .insert(orgs)
      .values({
        name: "Test Repo Custom Org",
        slug: testSlug,
      })
      .returning();

    // 2. Insert repository with custom commands and ingestion status
    const [createdRepo] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: testGithubRepoId,
        fullName: "devorbyx/monorepo",
        defaultBranch: "master",
        isActive: true,
        ingestionStatus: "indexing",
        testCommand: "bun test --coverage",
        lintCommand: "bun run lint",
      })
      .returning();

    expect(createdRepo).toBeDefined();
    expect(createdRepo.ingestionStatus).toBe("indexing");
    expect(createdRepo.testCommand).toBe("bun test --coverage");
    expect(createdRepo.lintCommand).toBe("bun run lint");

    // 3. Update ingestion status to 'ready'
    const [updatedRepo] = await db
      .update(repos)
      .set({ ingestionStatus: "ready" })
      .where(eq(repos.id, createdRepo.id))
      .returning();

    expect(updatedRepo.ingestionStatus).toBe("ready");

    // 4. Clean up parent org (cascades repo deletion)
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));

    const remainingRepos = await db.select().from(repos).where(eq(repos.id, createdRepo.id));
    expect(remainingRepos.length).toBe(0);
  });

  it("enforces compound unique constraint on issues(repo_id, github_issue_number) and respects defaults in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-issue-org-${timestamp}`;
    const testGithubRepoId = `gh_repo_issues_${timestamp}`;
    const testGithubIssueId = `gh_issue_${timestamp}`;

    // 1. Create parent org and repo
    const [createdOrg] = await db
      .insert(orgs)
      .values({
        name: "Test Issue Org",
        slug: testSlug,
      })
      .returning();

    const [createdRepo] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: testGithubRepoId,
        fullName: "devorbyx/issue-test-repo",
        defaultBranch: "main",
      })
      .returning();

    // 2. Insert issue with default values (empty body, default state 'open', default labels '[]')
    const [createdIssue] = await db
      .insert(issues)
      .values({
        repoId: createdRepo.id,
        githubIssueId: testGithubIssueId,
        githubIssueNumber: 1,
        title: "Fix authentication flow",
        authorGithubUsername: "devorbyx-bot",
      })
      .returning();

    expect(createdIssue).toBeDefined();
    expect(createdIssue.id).toBeDefined();
    expect(createdIssue.repoId).toBe(createdRepo.id);
    expect(createdIssue.githubIssueId).toBe(testGithubIssueId);
    expect(createdIssue.githubIssueNumber).toBe(1);
    expect(createdIssue.title).toBe("Fix authentication flow");
    expect(createdIssue.body).toBeNull();
    expect(createdIssue.state).toBe("open");
    expect(createdIssue.authorGithubUsername).toBe("devorbyx-bot");
    expect(createdIssue.labels).toEqual([]);
    expect(createdIssue.aiTriage).toBeNull();
    expect(createdIssue.createdAt).toBeInstanceOf(Date);
    expect(createdIssue.updatedAt).toBeInstanceOf(Date);

    // 3. The Constraint Test: Attempt to insert duplicate issue with same (repoId, githubIssueNumber)
    let duplicateIssueFailed = false;
    try {
      await db.insert(issues).values({
        repoId: createdRepo.id,
        githubIssueId: `different_issue_id_${timestamp}`,
        githubIssueNumber: 1,
        title: "Duplicate Issue Number",
        authorGithubUsername: "attacker",
      });
    } catch (err: unknown) {
      duplicateIssueFailed = true;
      const errorStr =
        String((err as { cause?: { message?: string } })?.cause?.message || "") +
        " " +
        String((err as Error)?.message || "");
      expect(errorStr).toMatch(
        /duplicate key value violates unique constraint|issues_repo_id_github_issue_number_unique/i
      );
    }
    expect(duplicateIssueFailed).toBe(true);

    // 4. Test cascading delete: deleting parent repo should delete child issue
    await db.delete(repos).where(eq(repos.id, createdRepo.id));

    const remainingIssues = await db.select().from(issues).where(eq(issues.id, createdIssue.id));
    expect(remainingIssues.length).toBe(0);

    // 5. Clean up org
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));
  });

  it("supports repo-scoped issue numbers, custom labels, and ai_triage metadata in postgres", async () => {
    if (!(await isDbAvailable())) {
      console.warn("Postgres database is not reachable. Skipping live database insertion test.");
      return;
    }

    const timestamp = Date.now();
    const testSlug = `test-issue-scoped-${timestamp}`;

    // 1. Create parent org and two distinct repos
    const [createdOrg] = await db
      .insert(orgs)
      .values({
        name: "Test Scoped Issue Org",
        slug: testSlug,
      })
      .returning();

    const [repoA] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `gh_repo_a_${timestamp}`,
        fullName: "devorbyx/repo-a",
        defaultBranch: "main",
      })
      .returning();

    const [repoB] = await db
      .insert(repos)
      .values({
        orgId: createdOrg.id,
        githubRepoId: `gh_repo_b_${timestamp}`,
        fullName: "devorbyx/repo-b",
        defaultBranch: "main",
      })
      .returning();

    // 2. Insert issue #42 in repoA with rich labels and AI triage JSONB
    const [issueInRepoA] = await db
      .insert(issues)
      .values({
        repoId: repoA.id,
        githubIssueId: `gh_issue_a_${timestamp}`,
        githubIssueNumber: 42,
        title: "Memory leak in background worker",
        body: "Detailed stack trace...",
        state: "open",
        authorGithubUsername: "core-dev",
        labels: ["bug", "high-priority", "agent-eligible"],
        aiTriage: {
          type: "bug",
          difficulty: "hard",
          likely_files: ["src/worker/pool.ts", "src/worker/memory.ts"],
          confidence: 0.96,
        },
      })
      .returning();

    // 3. Insert issue #42 in repoB with closed state (verifying same issue number in different repos works)
    const [issueInRepoB] = await db
      .insert(issues)
      .values({
        repoId: repoB.id,
        githubIssueId: `gh_issue_b_${timestamp}`,
        githubIssueNumber: 42,
        title: "Add documentation for REST API",
        state: "closed",
        authorGithubUsername: "tech-writer",
        labels: ["documentation"],
      })
      .returning();

    expect(issueInRepoA).toBeDefined();
    expect(issueInRepoB).toBeDefined();
    expect(issueInRepoA.githubIssueNumber).toBe(42);
    expect(issueInRepoB.githubIssueNumber).toBe(42);
    expect(issueInRepoA.labels).toEqual(["bug", "high-priority", "agent-eligible"]);
    expect(issueInRepoA.aiTriage).toEqual({
      type: "bug",
      difficulty: "hard",
      likely_files: ["src/worker/pool.ts", "src/worker/memory.ts"],
      confidence: 0.96,
    });
    expect(issueInRepoB.state).toBe("closed");

    // 4. Update state to closed
    const [updatedIssueA] = await db
      .update(issues)
      .set({ state: "closed" })
      .where(eq(issues.id, issueInRepoA.id))
      .returning();
    expect(updatedIssueA.state).toBe("closed");

    // 5. Clean up org (cascades deletion to repos and issues)
    await db.delete(orgs).where(eq(orgs.id, createdOrg.id));

    const remainingIssues = await db.select().from(issues).where(eq(issues.repoId, repoA.id));
    expect(remainingIssues.length).toBe(0);
  });
});
