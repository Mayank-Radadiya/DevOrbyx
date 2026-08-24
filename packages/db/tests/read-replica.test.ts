import { describe, expect, it } from "bun:test";
import postgres from "postgres";
import { client, readClient } from "../src";

function sameEndpoint(a: postgres.Sql, b: postgres.Sql): boolean {
  const oa = a.options;
  const ob = b.options;
  return (
    JSON.stringify(oa.host) === JSON.stringify(ob.host) &&
    oa.port === ob.port &&
    oa.database === ob.database
  );
}

describe("read replica routing", () => {
  it("exports both db and readDb clients", async () => {
    const mod = await import("../src");
    expect(mod.db).toBeDefined();
    expect(mod.readDb).toBeDefined();
  });

  it("falls back to the primary endpoint when DATABASE_READ_URL is unset", () => {
    if (process.env.DATABASE_READ_URL) return; // only meaningful without a replica configured
    expect(readClient).toBe(client);
  });

  it("replica client reaches a reachable postgres", async () => {
    try {
      await Promise.race([
        readClient`select 1`,
        new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 1500)),
      ]);
    } catch {
      // Live DB not available in this environment — same skip semantics as other suites.
      return;
    }
    expect(sameEndpoint(client, readClient)).toBe(process.env.DATABASE_READ_URL ? false : true);
  });

  it("forced-fallback subprocess instantiates both clients against one endpoint", async () => {
    const proc = Bun.spawnSync({
      cmd: [
        "bun",
        "-e",
        `delete process.env.DATABASE_READ_URL;
         const m = await import("${new URL("../src/index.ts", import.meta.url).pathname}");
         if (!m.db || !m.readDb) throw new Error("clients missing");
         console.log(JSON.stringify({ same: m.readClient === m.client }));`,
      ],
      env: { ...process.env, DATABASE_READ_URL: "" },
      stdout: "pipe",
      stderr: "pipe",
    });
    expect(proc.exitCode).toBe(0);
    const out = JSON.parse(proc.stdout.toString().trim().split("\n").pop()!);
    expect(out.same).toBe(true);
  });
});
