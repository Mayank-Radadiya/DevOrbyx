import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runLogin } from "../src/commands/auth.js";
import { ApiError, apiFetch } from "../src/utils/api.js";
import { loadConfig } from "../src/utils/config.js";

let cfgDir: string;
const io = { log: (_m: string) => {}, warn: (_m: string) => {} };

beforeEach(() => {
  cfgDir = join(tmpdir(), `devorbit-auth-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  mkdirSync(cfgDir, { recursive: true });
  process.env.DEVORBIT_CONFIG_DIR = cfgDir;
});

afterEach(() => {
  delete process.env.DEVORBIT_CONFIG_DIR;
  rmSync(cfgDir, { recursive: true, force: true });
});

describe("apiFetch", () => {
  it("throws ApiError with status 0 when the network is unreachable", async () => {
    const fetchSpy = spyOn(globalThis, "fetch").mockRejectedValue(new Error("ECONNREFUSED"));
    try {
      let caught: unknown;
      try {
        await apiFetch(
          { token: "do_pat_test", baseUrl: "http://localhost:59999" },
          "/api/v1/auth/verify"
        );
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(ApiError);
      expect((caught as ApiError).status).toBe(0);
      expect((caught as ApiError).message).toContain("Cannot reach DevOrbit");
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe("runLogin", () => {
  let fetchSpy: any;

  afterEach(() => {
    if (fetchSpy) {
      fetchSpy.mockRestore();
    }
  });

  it("verifies token, saves config, returns 0", async () => {
    fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          valid: true,
          user: { id: "u1", email: "dev@x.io" },
          orgs: [{ id: "org-1", name: "Acme", role: "owner" }],
        }),
        { status: 200 }
      )
    );
    const code = await runLogin({ token: "do_pat_ok", baseUrl: "http://fake" }, io);
    expect(code).toBe(0);
    expect(loadConfig().token).toBe("do_pat_ok");
    expect(loadConfig().orgId).toBe("org-1");
  });

  it("rejects invalid token with exit 1 and no save", async () => {
    fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 401 }));
    const code = await runLogin({ token: "do_pat_bad", baseUrl: "http://fake" }, io);
    expect(code).toBe(1);
    expect(loadConfig().token).toBeUndefined();
  });
});
