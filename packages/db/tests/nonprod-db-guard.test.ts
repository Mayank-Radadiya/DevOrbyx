import { describe, expect, it } from "bun:test";
import { assertNonProductionDatabaseIsolation } from "@devorbyx/db/nonprod-db-guard";

const isolatedHost = "preview-db.example.test";
const primaryUrl = `postgresql://unit:fixture-password@${isolatedHost}/unit?sslmode=require`;
const readUrl = `postgresql://unit:read-fixture@${isolatedHost}/unit?sslmode=require`;
const wrongUrl = "postgresql://unit:fixture-token@other-db.example.test/unit";
const poolEnv = { DATABASE_URL: primaryUrl, DATABASE_READ_URL: readUrl };
const previewEnv = { ...poolEnv, VERCEL_ENV: "preview", PREVIEW_DATABASE_HOST: isolatedHost };
const aliases = [
  "DATABASE_POOLED_URL",
  "POSTGRES_URL",
  "POSTGRES_URL_NON_POOLING",
  "DATABASE_URL_UNPOOLED",
] as const;

describe("shared DB isolation helper", () => {
  it("accepts an isolated development target with a matching explicit port", () => {
    const host = `${isolatedHost}:6432`;
    const url = `postgresql://${host}/unit`;
    expect(
      assertNonProductionDatabaseIsolation({
        VERCEL_ENV: "development",
        PREVIEW_DATABASE_HOST: host,
        DATABASE_URL: url,
        DATABASE_READ_URL: url,
      })
    ).toEqual({ host: isolatedHost, port: 6432 });
  });

  it("rejects a production host even when the URLs use different credentials", () => {
    expect(() =>
      assertNonProductionDatabaseIsolation({
        ...previewEnv,
        PRODUCTION_DATABASE_URL: `postgresql://prod:fixture-token@${isolatedHost}/other`,
      })
    ).toThrow(/PREVIEW_DATABASE_HOST.*PRODUCTION_DATABASE_URL/);
  });
});

function runDb(env: Record<string, string | undefined>, afterImport = ""): string {
  const result = Bun.spawnSync({
    cmd: [
      process.execPath,
      "--no-env-file",
      "-e",
      `try {
        const { Socket } = await import("node:net");
        Socket.prototype.connect = () => { throw new Error("unexpected database connection"); };
        const pools = await import("@devorbyx/db");
        ${afterImport}
        console.log("loaded");
      } catch (error) {
        console.log(error.message);
      }`,
    ],
    cwd: new URL("..", import.meta.url).pathname,
    env: { NODE_ENV: "test", ...env },
    stdout: "pipe",
    stderr: "pipe",
  });
  expect(result.exitCode).toBe(0);
  return result.stdout.toString().trim();
}

describe("runtime DB isolation", () => {
  it("preserves the local read fallback and does not require Vercel config in CI", () => {
    expect(
      runDb(
        {
          DATABASE_URL: process.env.DATABASE_URL,
          DATABASE_READ_URL: undefined,
        },
        'if (pools.client !== pools.readClient) throw new Error("read fallback missing");'
      )
    ).toBe("loaded");
  });

  it("does not apply Preview isolation in Vercel production", () => {
    expect(runDb({ ...poolEnv, VERCEL: "1", VERCEL_ENV: "production" })).toBe("loaded");
  });

  it("rejects missing isolated host before constructing either postgres client", () => {
    expect(
      runDb({
        ...previewEnv,
        PREVIEW_DATABASE_HOST: undefined,
        PGTARGETSESSIONATTRS: "constructor-was-called",
      })
    ).toMatch(/PREVIEW_DATABASE_HOST/);
  });

  it("rejects a blank isolated host", () => {
    expect(runDb({ ...previewEnv, PREVIEW_DATABASE_HOST: " " })).toMatch(/PREVIEW_DATABASE_HOST/);
  });

  it.each([undefined, "sandbox", "development"])(
    "fails closed on Vercel with VERCEL_ENV=%s and no isolated host",
    (VERCEL_ENV) => {
      expect(runDb({ ...poolEnv, VERCEL: "1", VERCEL_ENV })).toMatch(/PREVIEW_DATABASE_HOST/);
    }
  );

  it.each(["DATABASE_URL", "DATABASE_READ_URL"] as const)("requires an explicit %s", (key) => {
    expect(runDb({ ...previewEnv, [key]: undefined })).toContain(key);
  });

  it.each(["DATABASE_URL", "DATABASE_READ_URL", ...aliases])(
    "rejects a different host in %s",
    (key) => {
      expect(runDb({ ...previewEnv, [key]: wrongUrl })).toContain(key);
    }
  );

  it.each([
    "",
    "http://preview-db.example.test/unit",
    "postgresql://unit:%ZZ@preview-db.example.test/unit",
  ])("rejects a malformed or blank configured alias", (value) => {
    expect(runDb({ ...previewEnv, DATABASE_POOLED_URL: value })).toContain("DATABASE_POOLED_URL");
  });

  it.each(["host", "hostaddr", "options", "%48ost", "port", "dbname", "service"])(
    "rejects a routing override in %s",
    (key) => {
      expect(
        runDb({ ...previewEnv, DATABASE_URL: `${primaryUrl}&${key}=fixture-token` })
      ).toContain("DATABASE_URL");
    }
  );

  it.each(["DATABASE_URL", "DATABASE_READ_URL", ...aliases])(
    "rejects %s when it matches the production reference",
    (key) => {
      const value = key === "DATABASE_READ_URL" ? readUrl : primaryUrl;
      expect(runDb({ ...previewEnv, [key]: value, PRODUCTION_DATABASE_URL: value })).toContain(
        "PRODUCTION_DATABASE_URL"
      );
    }
  );

  it("rejects PROD_DATABASE_URL in a Preview deployment", () => {
    expect(runDb({ ...previewEnv, PROD_DATABASE_URL: wrongUrl })).toContain("PROD_DATABASE_URL");
  });

  it("keeps credentials and connection strings out of guard errors", () => {
    const message = runDb({ ...previewEnv, DATABASE_READ_URL: wrongUrl });
    expect(message).toContain("DATABASE_READ_URL");
    expect(message).not.toMatch(/postgresql:|fixture-password|fixture-token|other-db/);
  });

  it("keeps invalid driver options out of pool initialization errors", () => {
    const message = runDb({
      ...previewEnv,
      DATABASE_READ_URL: `${readUrl}&target_session_attrs=fixture-token`,
    });
    expect(message).toContain("DATABASE_READ_URL");
    expect(message).not.toContain("fixture-token");
  });

  it("constructs distinct primary and read clients for an isolated preview without connecting", () => {
    expect(
      runDb(
        {
          ...previewEnv,
          PGPORT: "6432",
          ...Object.fromEntries(aliases.map((key) => [key, primaryUrl])),
        },
        `if (pools.db.$client !== pools.client || pools.readDb.$client !== pools.readClient ||
            pools.client === pools.readClient || pools.client.options.host[0] !== "${isolatedHost}" ||
            pools.readClient.options.host[0] !== "${isolatedHost}" ||
            pools.client.options.port[0] !== 5432 || pools.readClient.options.port[0] !== 5432)
              throw new Error("wrong pools");`
      )
    ).toBe("loaded");
  });

  it.each(["client", "readClient"])("blocks reuse of %s after DB URL drift", (pool) => {
    expect(
      runDb(
        previewEnv,
        `const query = pools.${pool}.unsafe;
         process.env.DATABASE_READ_URL = ${JSON.stringify(wrongUrl)};
         query("select 1");`
      )
    ).toContain("DATABASE_READ_URL");
  });

  it.each(["await query", "query.execute()"])("rechecks lazy query isolation at %s", (submit) => {
    expect(
      runDb(
        previewEnv,
        `const query = pools.readClient.unsafe("select 1").values();
         process.env.DATABASE_READ_URL = ${JSON.stringify(wrongUrl)};
         ${submit};`
      )
    ).toContain("DATABASE_READ_URL");
  });

  it("blocks stale pools when both the URLs and the expected host change", () => {
    expect(
      runDb(
        previewEnv,
        `process.env.PREVIEW_DATABASE_HOST = "other-db.example.test";
         process.env.DATABASE_URL = process.env.DATABASE_READ_URL = ${JSON.stringify(wrongUrl)};
         pools.client.unsafe("select 1");`
      )
    ).toMatch(/DATABASE_URL.*changed/);
  });

  it("rechecks the global pool cache when the module reloads", () => {
    expect(
      runDb(
        previewEnv,
        `process.env.POSTGRES_URL = ${JSON.stringify(wrongUrl)};
         const entry = require.resolve("@devorbyx/db");
         delete require.cache[entry];
         require(entry);`
      )
    ).toContain("POSTGRES_URL");
  });

  it("blocks reuse of an isolated pool when the Vercel markers disappear", () => {
    expect(
      runDb(previewEnv, 'delete process.env.VERCEL_ENV; pools.readClient.unsafe("select 1");')
    ).toMatch(/VERCEL_ENV/);
  });
});
