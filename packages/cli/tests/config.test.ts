import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { mkdirSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig, saveConfig } from "../src/utils/config.js";

let dir: string;

beforeEach(() => {
  dir = join(tmpdir(), `devorbit-cfg-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(dir, { recursive: true });
  process.env.DEVORBIT_CONFIG_DIR = dir;
});

afterEach(() => {
  delete process.env.DEVORBIT_CONFIG_DIR;
  rmSync(dir, { recursive: true, force: true });
});

describe("config", () => {
  it("round-trips and enforces 600 file / 700 dir perms", () => {
    saveConfig({ token: "do_pat_x", orgId: "org-1", baseUrl: "http://localhost:3000" });
    const fileStat = statSync(join(dir, "config.json"));
    expect(fileStat.mode & 0o777).toBe(0o600);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(loadConfig()).toEqual({
      token: "do_pat_x",
      orgId: "org-1",
      baseUrl: "http://localhost:3000",
    });
  });

  it("returns empty object when no config exists", () => {
    expect(loadConfig()).toEqual({});
  });
});
