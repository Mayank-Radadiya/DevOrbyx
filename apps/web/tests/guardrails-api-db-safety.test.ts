import { expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const testUrl = "postgresql://tester@127.0.0.1:5432/devorbyx_test";
const otherUrl = "postgresql://tester@db.example.invalid/devorbyx_test";
const appUrl = "postgresql://tester@127.0.0.1:5432/devorbyx";
const socketAttempt = "guardrails test attempted a socket connection";

function runGuardrailsTest(overrides: Record<string, string | undefined>) {
  const directory = mkdtempSync(join(tmpdir(), "guardrails-db-safety-"));

  try {
    const preload = join(directory, "block-sockets.mjs");
    writeFileSync(
      preload,
      `import { Socket } from "node:net";
Socket.prototype.connect = function () {
  console.error(${JSON.stringify(socketAttempt)});
  throw new Error("Socket connections are blocked in this regression test");
};`
    );

    return spawnSync(
      process.execPath,
      ["test", "--no-env-file", "--preload", preload, "./tests/guardrails-api.test.ts"],
      {
        cwd: new URL("..", import.meta.url),
        encoding: "utf8",
        env: { PATH: process.env.PATH, NODE_ENV: "test", ...overrides },
        timeout: 10_000,
      }
    );
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

it.each<[string, Record<string, string>]>([
  ["no database URL", {}],
  ["an ambient application URL only", { DATABASE_URL: otherUrl }],
  ["an opt-in for a different URL", { DATABASE_URL: otherUrl, TEST_DATABASE_URL: testUrl }],
  ["a non-loopback target", { DATABASE_URL: otherUrl, TEST_DATABASE_URL: otherUrl }],
  ["the application database name", { DATABASE_URL: appUrl, TEST_DATABASE_URL: appUrl }],
  [
    "a different read pool",
    { DATABASE_URL: testUrl, TEST_DATABASE_URL: testUrl, DATABASE_READ_URL: otherUrl },
  ],
  ["an explicit skip", { DATABASE_URL: testUrl, TEST_DATABASE_URL: testUrl, SKIP_LIVE_DB: "1" }],
])("skips the guardrails live case without opening a socket with %s", (_, env) => {
  const result = runGuardrailsTest(env);
  expect(result.error).toBeUndefined();
  expect(result.stderr).not.toContain(socketAttempt);
  expect(result.status).toBe(0);
  expect(result.stderr).toMatch(/\b1 skip\b/);
});

it("runs the live case when the dedicated loopback database is explicitly configured", () => {
  const result = runGuardrailsTest({ DATABASE_URL: testUrl, TEST_DATABASE_URL: testUrl });
  expect(result.error).toBeUndefined();
  expect(result.stderr).toContain(socketAttempt);
  expect(result.stderr).toContain("queries correctly across orgs and repo filters");
  expect(result.stderr).toMatch(/\b1 fail\b/);
  expect(result.status).toBe(1);
});
