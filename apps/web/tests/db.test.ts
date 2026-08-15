import { describe, expect, it } from "bun:test";
import { eq, getTableColumns } from "drizzle-orm";
import { db, schema } from "../src/db";
import { orgs, users } from "../src/db/schema";

describe("@devorbyx/web db schema suite", () => {
  it("exports valid db client and schema", () => {
    expect(db).toBeDefined();
    expect(schema).toBeDefined();
    expect(schema.orgs).toBeDefined();
    expect(schema.users).toBeDefined();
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

  it("enforces unique constraint on users.github_id in postgres", async () => {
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
});
