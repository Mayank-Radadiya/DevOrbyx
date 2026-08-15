import { describe, expect, it } from "bun:test";
import { getTableColumns } from "drizzle-orm";
import { db, schema } from "../src/db";
import { orgs } from "../src/db/schema";

describe("@devorbyx/web db schema suite", () => {
  it("exports valid db client and schema", () => {
    expect(db).toBeDefined();
    expect(schema).toBeDefined();
    expect(schema.orgs).toBeDefined();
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
});
