import { expect, test } from "bun:test";
import { SQL } from "drizzle-orm";
import { getTableConfig, IndexedColumn, PgDialect } from "drizzle-orm/pg-core";
import { readFileSync } from "node:fs";
import snapshot from "../src/migrations/meta/0076_snapshot.json";
import journal from "../src/migrations/meta/_journal.json";
import { complianceLogs } from "../src/schema/compliance";

const tag = "0087_compliance_logs";
const table = snapshot.tables["public.compliance_logs"];
const columns = Object.values(table.columns).map((column) => ({
  ...column,
  default: "default" in column ? column.default : undefined,
}));
const indexes = Object.values(table.indexes);
const dialect = new PgDialect();

function readStatements(path: string): string[] {
  const sql = readFileSync(new URL(`../src/migrations/${path}`, import.meta.url), "utf8");
  return sql
    .split("--> statement-breakpoint")
    .map((statement) => statement.replace(/\s+/g, " ").trim());
}

test("the compliance_logs snapshot matches the Drizzle table", () => {
  const config = getTableConfig(complianceLogs);
  expect(config.name).toBe(table.name);
  expect(config.schema ?? "").toBe(table.schema);
  expect(
    config.columns.map((column) => ({
      name: column.name,
      type: column.getSQLType(),
      primaryKey: column.primary,
      notNull: column.notNull,
      default:
        column.default instanceof SQL
          ? dialect.sqlToQuery(column.default).sql
          : column.default === undefined
            ? undefined
            : `'${column.default}'`,
    }))
  ).toEqual(columns);

  expect<unknown>(
    config.indexes.map(({ config: index }) => ({
      name: index.name,
      method: index.method,
      isUnique: index.unique,
      concurrently: index.concurrently ?? false,
      with: index.with ?? {},
      columns: index.columns.map((column) => {
        expect(column).toBeInstanceOf(IndexedColumn);
        if (!(column instanceof IndexedColumn)) throw new Error("Expected a column index");
        return {
          expression: column.name,
          isExpression: false,
          asc: column.indexConfig.order === "asc",
          nulls: column.indexConfig.nulls,
        };
      }),
    }))
  ).toEqual(indexes);
  for (const { config: index } of config.indexes) {
    expect(index.where).toBeUndefined();
    expect(index.only).toBe(false);
  }

  expect(config.foreignKeys).toHaveLength(Object.keys(table.foreignKeys).length);
  expect(config.primaryKeys).toHaveLength(Object.keys(table.compositePrimaryKeys).length);
  expect(config.uniqueConstraints).toHaveLength(Object.keys(table.uniqueConstraints).length);
  expect(config.checks).toHaveLength(Object.keys(table.checkConstraints).length);
  expect(config.policies).toHaveLength(Object.keys(table.policies).length);
  expect(config.enableRLS).toBe(table.isRLSEnabled);
});

test("the journal replays compliance_logs with its snapshot columns and indexes", () => {
  expect(journal.entries.find((entry) => entry.tag === tag)?.tag).toBe(tag);
  const definitions = columns.map((column) =>
    [
      `"${column.name}"`,
      column.type,
      column.primaryKey ? "PRIMARY KEY" : "",
      column.default ? `DEFAULT ${column.default}` : "",
      column.notNull ? "NOT NULL" : "",
    ]
      .filter(Boolean)
      .join(" ")
  );

  expect(readStatements(`${tag}.sql`)).toEqual([
    `CREATE TABLE IF NOT EXISTS "${table.name}" ( ${definitions.join(", ")} );`,
    ...indexes.map(
      (index) =>
        `CREATE INDEX IF NOT EXISTS "${index.name}" ON "${table.name}" USING ${index.method} (${index.columns.map((column) => `"${column.expression}"`).join(", ")});`
    ),
  ]);
});

test("the compliance_logs journal entry follows 0086 and has a guarded rollback", () => {
  const previous = journal.entries[86];
  const entry = journal.entries[87];
  expect(previous.tag).toBe("0086_preview_cleanup_index");
  expect(entry?.tag).toBe(tag);
  expect(entry).toMatchObject({ idx: 87, version: previous.version, tag, breakpoints: true });
  expect(entry.when).toBeGreaterThan(previous.when);
  expect(readStatements(`rollbacks/${tag}.down.sql`)).toEqual([
    `DROP TABLE IF EXISTS "${table.name}";`,
  ]);
});
