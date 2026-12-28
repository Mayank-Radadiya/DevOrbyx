import { expect, test } from "bun:test";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import journal from "../src/migrations/meta/_journal.json";

const migrationsDir = join(import.meta.dir, "../src/migrations");
const originalTag = "0076_next_colleen_wing";
const repairTag = "0085_repair_0076_roi_metrics";

function readMigration(file: string): string {
  return readFileSync(join(migrationsDir, file), "utf8");
}

function normalizeSql(sql: string): string {
  return sql
    .replace(/--[^\n]*/g, "")
    .replace(/\s+/g, " ")
    .replace(/\bON (?:DELETE|UPDATE) (?:cascade|set null|no action)\b/gi, (clause) =>
      clause.toUpperCase()
    )
    .replace(/\s*([(),;])\s*/g, "$1")
    .trim();
}

test("journal indices and forward/rollback files have one-to-one parity through 0085", () => {
  const { entries } = journal;
  const tags = entries.map(({ tag }) => tag);

  // Keep checking parity for subsequent migrations without requiring this test to change.
  expect(entries.length).toBeGreaterThanOrEqual(86);
  expect(entries.map(({ idx }) => idx)).toEqual(entries.map((_, index) => index));
  expect(
    readdirSync(migrationsDir)
      .filter((file) => file.endsWith(".sql"))
      .sort()
  ).toEqual(tags.map((tag) => `${tag}.sql`).sort());
  expect(
    readdirSync(join(migrationsDir, "rollbacks"))
      .filter((file) => file.endsWith(".sql"))
      .sort()
  ).toEqual(tags.map((tag) => `${tag}.down.sql`).sort());
});

test("0085 follows the 0082–0084 timestamp sequence without retiming 0075 or 0076", () => {
  const { entries } = journal;
  expect(entries.slice(75, 77).map(({ tag, when }) => [tag, when])).toEqual([
    ["0075_runs_clarifying_pause", 1788970000000],
    [originalTag, 1788755420370],
  ]);
  const recent = entries.slice(82, 86);
  expect(recent.map(({ tag }) => tag)).toEqual([
    "0082_user_display_name",
    "0083_github_installation_unique",
    "0084_scim_deactivated_members",
    repairTag,
  ]);
  expect(recent[2].when).toBe(1788997000000);
  expect(recent[1].when).toBeGreaterThan(recent[0].when);
  expect(recent[2].when).toBeGreaterThan(recent[1].when);
  expect(recent[3].when).toBeGreaterThan(recent[2].when);
});

test("0085 restores all 0076 definitions with replay guards", () => {
  const original = readMigration(`${originalTag}.sql`);
  const table = '"public"."roi_metrics"';
  const columns = [...original.matchAll(/^\s*("\w+" .+?),?$/gm)].map(
    ([, definition]) => `ADD COLUMN IF NOT EXISTS ${definition.replace(" PRIMARY KEY", "")}`
  );
  const constraints = [
    '"roi_metrics_pkey" PRIMARY KEY ("id")',
    ...[...original.matchAll(/\bCONSTRAINT ([^;\n]+)/g)].map(([, definition]) => definition),
  ];
  const guardedConstraints = constraints.map((definition) => {
    const [, name] = definition.split('"');
    return `
      IF NOT EXISTS (
        SELECT 1 FROM pg_catalog.pg_constraint
        WHERE conrelid = 'public.roi_metrics'::regclass AND conname = '${name}'
      ) THEN
        ALTER TABLE ${table} ADD CONSTRAINT ${definition};
      END IF;`;
  });
  const indexes = [...original.matchAll(/^CREATE INDEX ([^;]+);/gm)].map(
    ([, definition]) => `CREATE INDEX IF NOT EXISTS ${definition.replace('"roi_metrics"', table)};`
  );

  expect(
    readMigration(`${repairTag}.sql`).split("--> statement-breakpoint").map(normalizeSql)
  ).toEqual(
    [
      `CREATE TABLE IF NOT EXISTS ${table} ();`,
      `ALTER TABLE ${table} ${columns.join(", ")};`,
      `DO $$ BEGIN ${guardedConstraints.join(" ")} END; $$;`,
      ...indexes,
    ].map(normalizeSql)
  );
});

test("0085 rollback preserves ROI rows and schema", () => {
  expect(normalizeSql(readMigration(`rollbacks/${repairTag}.down.sql`))).toBe("SELECT 1;");
});
