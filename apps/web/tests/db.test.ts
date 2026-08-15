import { describe, expect, it } from "bun:test";
import { eq, getTableColumns, sql } from "drizzle-orm";
import { db, schema } from "../src/db";
import { orgMemberships, orgRoleEnum, orgs, users } from "../src/db/schema";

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
});
