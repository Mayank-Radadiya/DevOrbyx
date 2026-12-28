import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import journal from "../src/migrations/meta/_journal.json";

const migrationsDir = join(import.meta.dir, "../src/migrations");
const repairTag = "0085_repair_0076_roi_metrics";
const clientOptions = {
  max: 1,
  prepare: false,
  connect_timeout: 5,
  onnotice: () => {},
};

async function withDatabase<Result>(
  admin: postgres.Sql,
  serviceUrl: URL,
  name: string,
  verify: (sql: postgres.Sql) => Promise<Result>
): Promise<Result> {
  // Fail if the name already exists so cleanup only drops databases this run created.
  await admin`CREATE DATABASE ${admin(name)}`;
  const url = new URL(serviceUrl);
  url.pathname = `/${name}`;
  const sql = postgres(url.href, clientOptions);
  try {
    await sql`CREATE EXTENSION IF NOT EXISTS vector`;
    return await verify(sql);
  } finally {
    await sql.end();
    await admin`DROP DATABASE ${admin(name)}`;
  }
}

async function migrateThrough(sql: postgres.Sql, folder: string, lastIndex: number): Promise<void> {
  // Keep the original entries and timestamps so Drizzle makes the real skip decision.
  const entries = journal.entries.slice(0, lastIndex + 1);
  await writeFile(join(folder, "meta/_journal.json"), JSON.stringify({ ...journal, entries }));
  await migrate(drizzle(sql), { migrationsFolder: folder });
}

async function roiSchema(sql: postgres.Sql) {
  const columns = await sql`
    SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type,
           a.attnum AS position, a.attnotnull AS required,
           pg_get_expr(d.adbin, d.adrelid) AS default_expression
    FROM pg_attribute a
    LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
    WHERE a.attrelid = 'public.roi_metrics'::regclass AND a.attnum > 0 AND NOT a.attisdropped
    ORDER BY a.attnum
  `;
  const constraints = await sql<{ kind: string }[]>`
    SELECT conname AS name, contype AS kind, convalidated AS validated,
           pg_get_constraintdef(oid) AS definition
    FROM pg_constraint WHERE conrelid = 'public.roi_metrics'::regclass
    ORDER BY conname
  `;
  const indexes = await sql`
    SELECT pg_get_indexdef(indexrelid) AS definition, indisvalid AS valid, indisready AS ready
    FROM pg_index WHERE indrelid = 'public.roi_metrics'::regclass
    ORDER BY definition
  `;
  return { columns: [...columns], constraints: [...constraints], indexes: [...indexes] };
}

async function roiRows(sql: postgres.Sql) {
  return [
    ...(await sql`SELECT to_jsonb(roi)::text AS row FROM public.roi_metrics roi ORDER BY id`),
  ];
}

async function seedRoiRows(sql: postgres.Sql): Promise<void> {
  const [{ id: orgId }] = await sql`
    INSERT INTO orgs (name, slug) VALUES ('0085 Replay', 'migration-0085') RETURNING id
  `;
  const [{ id: userId }] = await sql`
    INSERT INTO users (github_id, github_username) VALUES ('85001', 'replay-user') RETURNING id
  `;
  const [{ id: repoId }] = await sql`
    INSERT INTO repos (org_id, github_repo_id, full_name, default_branch)
    VALUES (${orgId}, '85002', 'replay/fixture', 'main') RETURNING id
  `;
  const [{ id: issueId }] = await sql`
    INSERT INTO issues (repo_id, github_issue_id, github_issue_number, title, author_github_username)
    VALUES (${repoId}, '85003', 1, 'Fixture issue', 'replay-user') RETURNING id
  `;
  const [{ id: runId }] = await sql`
    INSERT INTO runs (org_id, repo_id, issue_id, triggered_by_user_id)
    VALUES (${orgId}, ${repoId}, ${issueId}, ${userId}) RETURNING id
  `;
  await sql`INSERT INTO public.roi_metrics (repo_id, pr_number) VALUES (${repoId}, 2)`;
  await sql`
    INSERT INTO public.roi_metrics
      (repo_id, pr_number, pr_title, merged_at, run_id, issue_id, ai_cost_usd,
       human_hours_saved, hourly_rate_usd, created_at)
    VALUES (${repoId}, 3, 'Fixture PR', '2026-01-02T03:04:05.123456Z', ${runId}, ${issueId},
            1.234567, 2.50, 125.00, '2026-01-02T03:04:06.654321Z')
  `;
}

async function applySqlFile(sql: postgres.Sql, file: string): Promise<void> {
  const contents = await readFile(join(migrationsDir, file), "utf8");
  await sql.begin(async (tx) => {
    for (const statement of contents.split("--> statement-breakpoint")) {
      await tx.unsafe(statement);
    }
  });
}

async function assertRoiPreserved(
  sql: postgres.Sql,
  schema: Awaited<ReturnType<typeof roiSchema>>,
  rows: Awaited<ReturnType<typeof roiRows>>,
  phase: string
): Promise<void> {
  assert.deepEqual(await roiSchema(sql), schema, `${phase} changed the 0076 schema`);
  assert.deepEqual(await roiRows(sql), rows, `${phase} changed the ROI rows`);
}

async function verify(): Promise<void> {
  assert(
    process.env.CI === "true" && process.env.GITHUB_ACTIONS === "true",
    "Run the 0085 replay proof only in GitHub Actions"
  );

  // Use the CI test job's loopback service. Application DATABASE_URL is never used here.
  const serviceUrl = new URL("postgresql://postgres:postgres@127.0.0.1:5432/postgres");
  const folder = await mkdtemp(join(tmpdir(), "devorbyx-migration-0085-"));
  const admin = postgres(serviceUrl.href, clientOptions);
  const repairFile = `${repairTag}.sql`;
  try {
    await mkdir(join(folder, "meta"));
    for (const { tag } of journal.entries.slice(0, 86)) {
      const file = `${tag}.sql`;
      await symlink(join(migrationsDir, file), join(folder, file));
    }

    console.log("Scenario B: fresh database, two populated replays, then rollback");
    const originalSchema = await withDatabase(
      admin,
      serviceUrl,
      "devorbyx_test_fresh_0085",
      async (sql) => {
        await migrateThrough(sql, folder, 84);
        const schema = await roiSchema(sql);
        assert.equal(schema.columns.length, 11);
        assert.deepEqual(schema.constraints.map(({ kind }) => kind).sort(), [
          "f",
          "f",
          "f",
          "p",
          "u",
        ]);
        // The PK and UNIQUE also own indexes, in addition to the two explicit indexes.
        assert.equal(schema.indexes.length, 4);

        await migrateThrough(sql, folder, 85);
        await assertRoiPreserved(sql, schema, [], "Fresh migration 0085");
        await seedRoiRows(sql);
        const rows = await roiRows(sql);
        assert.equal(rows.length, 2);
        for (const replay of [1, 2]) {
          await applySqlFile(sql, repairFile);
          await assertRoiPreserved(sql, schema, rows, `Fresh replay ${replay}`);
        }
        await applySqlFile(sql, `rollbacks/${repairTag}.down.sql`);
        await assertRoiPreserved(sql, schema, rows, "Fresh rollback");
        return schema;
      }
    );
    console.log("Scenario B passed");

    console.log("Scenario A: upgrade from 0075 with 0076 skipped, then populated replay");
    await withDatabase(admin, serviceUrl, "devorbyx_test_skipped_0076", async (sql) => {
      await migrateThrough(sql, folder, 75);
      await migrateThrough(sql, folder, 84);
      const [{ relation }] = await sql`SELECT to_regclass('public.roi_metrics')::text AS relation`;
      assert.equal(relation, null, "Drizzle should have skipped 0076 on the upgrade from 0075");
      const applied = await sql<{ timestamp: string }[]>`
        SELECT created_at::text AS timestamp FROM drizzle.__drizzle_migrations ORDER BY id
      `;
      const expected = journal.entries.slice(0, 85).filter(({ idx }) => idx !== 76);
      assert.deepEqual(
        applied.map(({ timestamp }) => timestamp),
        expected.map(({ when }) => String(when)),
        "The upgrade must reach 0084 and skip only 0076"
      );

      await migrateThrough(sql, folder, 85);
      await assertRoiPreserved(sql, originalSchema, [], "Skipped-0076 upgrade to 0085");
      await seedRoiRows(sql);
      const rows = await roiRows(sql);
      assert.equal(rows.length, 2);
      await applySqlFile(sql, repairFile);
      await assertRoiPreserved(sql, originalSchema, rows, "Repaired database replay");
    });
    console.log("Scenario A passed");
  } finally {
    await admin.end();
    await rm(folder, { recursive: true, force: true });
  }
}

await verify();
