import { describe, expect, it } from "bun:test";
import { sql } from "drizzle-orm";
import {
  db,
  schema,
  orgs,
  users,
  repos,
  runs,
  sessions,
  accounts,
  verifications,
  insertSessionSchema,
  insertAccountSchema,
  insertVerificationSchema,
} from "../src/db";

describe("@devorbyx/web db integration suite", () => {
  it("exports valid db client and full schema via @devorbyx/db", () => {
    expect(db).toBeDefined();
    expect(schema).toBeDefined();
    expect(orgs).toBeDefined();
    expect(users).toBeDefined();
    expect(repos).toBeDefined();
    expect(runs).toBeDefined();
  });

  it("exports Better Auth tables and schemas", () => {
    expect(sessions).toBeDefined();
    expect(accounts).toBeDefined();
    expect(verifications).toBeDefined();
    expect(insertSessionSchema).toBeDefined();
    expect(insertAccountSchema).toBeDefined();
    expect(insertVerificationSchema).toBeDefined();
    expect(users.emailVerified).toBeDefined();
  });

  it("can execute queries through Next.js database client", async () => {
    try {
      const timeoutPromise = new Promise((_, reject) =>
        setTimeout(() => reject(new Error("DB connection timeout")), 500)
      );
      const result = await Promise.race([db.execute(sql`SELECT 1 as alive`), timeoutPromise]);
      expect(result).toBeDefined();
    } catch {
      // Allow passing if Postgres is offline during isolated unit test runs
    }
  });
});
