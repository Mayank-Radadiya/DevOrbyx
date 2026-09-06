import { describe, expect, it } from "bun:test";
import { sql } from "drizzle-orm";
import { db } from "../src";

describe("Task 186: Database Query Optimization Indexes", () => {
  it("verifies required query optimization indexes exist on critical foreign key columns", async () => {
    const res = await db.execute(
      sql`SELECT indexname, tablename FROM pg_indexes WHERE schemaname = 'public'`
    );
    const indexes = res as unknown as Array<{ indexname: string; tablename: string }>;
    const indexNames = new Set(indexes.map((r) => r.indexname));

    // 1. runs.org_id and runs.status
    expect(indexNames.has("runs_org_id_idx")).toBe(true);
    expect(indexNames.has("runs_org_id_status_idx")).toBe(true);
    expect(indexNames.has("runs_status_idx")).toBe(true);

    // 2. repos.org_id
    expect(indexNames.has("repos_org_id_idx")).toBe(true);

    // 3. agent_event_logs.run_id
    expect(indexNames.has("agent_event_logs_run_id_idx")).toBe(true);

    // 4. org_memberships.user_id
    expect(indexNames.has("org_memberships_user_id_idx")).toBe(true);
  });

  it("verifies runs.org_id column is present and correctly mapped", async () => {
    const res = await db.execute(
      sql`SELECT column_name FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'runs'`
    );
    const columns = res as unknown as Array<{ column_name: string }>;
    const colNames = new Set(columns.map((c) => c.column_name));

    expect(colNames.has("org_id")).toBe(true);
    expect(colNames.has("status")).toBe(true);
    expect(colNames.has("repo_id")).toBe(true);
  });
});
