import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "bun:test";

const distIndex = join(import.meta.dir, "..", "dist", "index.js");

describe("bin (compiled)", () => {
  let cfgDir: string;

  afterEach(() => {
    rmSync(cfgDir, { recursive: true, force: true });
  });

  it.skipIf(!existsSync(distIndex))(
    "auth login --token reaches handler: unreachable base-url exits 1, saves no config",
    { timeout: 15_000 },
    () => {
      cfgDir = mkdtempSync(join(tmpdir(), "devorbit-bin-"));
      const res = spawnSync(
        process.execPath,
        [
          distIndex,
          "auth",
          "login",
          "--token",
          "do_pat_fake123",
          "--base-url",
          "http://localhost:59999",
        ],
        {
          env: { ...process.env, DEVORBIT_CONFIG_DIR: cfgDir },
          stdio: ["ignore", "pipe", "pipe"],
          encoding: "utf8",
        }
      );
      expect(res.stderr).toContain("Cannot reach DevOrbit");
      expect(res.status).toBe(1);
      expect(existsSync(join(cfgDir, "config.json"))).toBe(false);
    }
  );
});
