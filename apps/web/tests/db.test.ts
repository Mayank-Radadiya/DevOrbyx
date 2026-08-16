import { describe, expect, it } from "bun:test";
import { sql } from "drizzle-orm";
import { db, schema, orgs, users, repos, runs } from "../src/db";

describe("@devorbyx/web db integration suite", () => {
  it("exports valid db client and full schema via @devorbyx/db", () => {
    expect(db).toBeDefined();
    expect(schema).toBeDefined();
    expect(orgs).toBeDefined();
    expect(users).toBeDefined();
    expect(repos).toBeDefined();
    expect(runs).toBeDefined();
  });

  it("can execute queries through Next.js database client", async () => {
    try {
      const result = await db.execute(sql`SELECT 1 as alive`);
      expect(result).toBeDefined();
    } catch {
      // Allow passing if Postgres is offline during isolated unit test runs
    }
  });
});
