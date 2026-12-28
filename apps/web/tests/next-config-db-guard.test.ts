import { describe, expect, it } from "bun:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const webDir = fileURLToPath(new URL("..", import.meta.url));
const previewHost = "preview-db.example.test:6543";
const previewUrl = `postgresql://tester@${previewHost}/app`;
const productionUrl = "postgresql://tester@prod-db.example.test:6543/app";

function loadConfig(overrides: Record<string, string | undefined> = {}) {
  return spawnSync(
    "node",
    [
      "-e",
      `
        const assert = require("node:assert/strict");
        const { resolve } = require("node:path");
        const { transpileConfig } = require("next/dist/build/next-config-ts/transpile-config.js");
        const dir = process.cwd();

        transpileConfig({ nextConfigPath: resolve(dir, "next.config.ts"), dir })
          .then(() => {
            const dbEntry = require.resolve("@devorbyx/db");
            assert.ok(!require.cache[dbEntry], "Next config loaded the DB pool entry point");
          })
          .catch((error) => {
            console.error(error.cause?.message ?? error.message);
            process.exitCode = 1;
          });
      `,
    ],
    {
      cwd: webDir,
      encoding: "utf8",
      env: {
        PATH: process.env.PATH,
        NODE_ENV: "production",
        VERCEL: "1",
        VERCEL_ENV: "preview",
        PREVIEW_DATABASE_HOST: previewHost,
        DATABASE_URL: previewUrl,
        DATABASE_READ_URL: previewUrl,
        ...overrides,
      },
    }
  );
}

describe("database isolation when Next loads its config", () => {
  it("loads on Node with isolated preview URLs", () => {
    const result = loadConfig();
    expect(result.error).toBeUndefined();
    expect(result.status).toBe(0);
  });

  it("rejects a preview primary URL pointing at production", () => {
    const result = loadConfig({ DATABASE_URL: productionUrl });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("DATABASE_URL must point to PREVIEW_DATABASE_HOST");
  });

  it("also rejects a production read URL outside Vercel preview", () => {
    const result = loadConfig({ VERCEL_ENV: "development", DATABASE_READ_URL: productionUrl });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("DATABASE_READ_URL must point to PREVIEW_DATABASE_HOST");
  });

  it("requires a read URL on Vercel preview", () => {
    const result = loadConfig({ DATABASE_READ_URL: undefined });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("DATABASE_READ_URL is required");
  });
});
