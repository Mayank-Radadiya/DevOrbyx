import { afterEach, beforeEach, describe, expect, it, spyOn } from "bun:test";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runScan } from "../src/commands/scan.js";
import { saveConfig } from "../src/utils/config.js";

function gitInit(dir: string) {
  execFileSync("git", ["init"], { cwd: dir });
  execFileSync("git", ["config", "user.email", "t@t.io"], { cwd: dir });
  execFileSync("git", ["config", "user.name", "t"], { cwd: dir });
  execFileSync("git", ["commit", "--allow-empty", "-qm", "init"], { cwd: dir });
}

describe("runScan", () => {
  let dir: string;
  let logs: string[];
  let errs: string[];
  let exitCode: number | null;
  let fetchSpy: any;
  const io = () => ({
    log: (m: string) => logs.push(m),
    err: (m: string) => errs.push(m),
    exit: (c: number) => {
      exitCode = c;
    },
    isTTY: false,
  });

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "devorbit-scan-"));
    gitInit(dir);
    process.env.DEVORBIT_CONFIG_DIR = join(dir, "cfg");
    saveConfig({ token: "do_pat_t", orgId: "org-1", baseUrl: "http://fake" });
    logs = [];
    errs = [];
    exitCode = null;
  });
  afterEach(() => {
    fetchSpy?.mockRestore();
    rmSync(dir, { recursive: true, force: true });
    delete process.env.DEVORBIT_CONFIG_DIR;
  });

  const okResponse = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
  const scanBody = (over: Record<string, unknown> = {}) => ({
    engine: "ai",
    clean: false,
    summary: { strict: 0, warning: 0, info: 0 },
    violations: [],
    scannedFiles: 0,
    skippedFiles: [],
    ...over,
  });

  it("EXIT CODE TEST: --ci exits 1 when API reports a critical violation", async () => {
    writeFileSync(join(dir, "app.ts"), "changed\n");
    execFileSync("git", ["add", "app.ts"], { cwd: dir });
    fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(
      okResponse(
        scanBody({
          summary: { strict: 1, warning: 0, info: 0 },
          violations: [
            {
              guardrailId: null,
              guardrailName: "No secrets",
              severity: "strict",
              file: "app.ts",
              line: 1,
              message: "hardcoded credential",
            },
          ],
        })
      )
    );
    await runScan({ ci: true, cwd: dir }, io());
    expect(exitCode).toBe(1);
    expect(logs.join("\n")).toContain("CRITICAL");
  });

  it("--ci exits 0 (never calls exit nonzero) when clean", async () => {
    fetchSpy = spyOn(globalThis, "fetch").mockResolvedValue(okResponse(scanBody({ clean: true })));
    await runScan({ ci: true, cwd: dir }, io());
    expect(exitCode).toBeNull();
    expect(logs.join("\n")).toContain("Clean");
  });

  it("skips .env and lockfiles before upload", async () => {
    writeFileSync(join(dir, ".env"), "X=1\n");
    writeFileSync(join(dir, "package-lock.json"), "{}\n");
    writeFileSync(join(dir, "a.ts"), "ok\n");
    execFileSync("git", ["add", "."], { cwd: dir });
    let sent: any;
    fetchSpy = spyOn(globalThis, "fetch").mockImplementation(async (_u: any, init: any) => {
      sent = JSON.parse(init.body);
      return okResponse(scanBody({ clean: true }));
    });
    await runScan({ ci: true, cwd: dir }, io());
    const paths = sent.files.map((f: any) => f.path);
    expect(paths).toContain("a.ts");
    expect(paths).not.toContain(".env");
    expect(paths).not.toContain("package-lock.json");
  });

  it("fails closed: --ci exits 1 when API unreachable", async () => {
    fetchSpy = spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    await runScan({ ci: true, cwd: dir }, io());
    expect(exitCode).toBe(1);
  });

  it("errors cleanly outside a git repo", async () => {
    const notRepo = mkdtempSync(join(tmpdir(), "devorbit-nogit-"));
    await runScan({ ci: true, cwd: notRepo }, io());
    expect(exitCode).toBe(1);
    expect(errs.join("\n")).toMatch(/[Nn]ot a git/i);
    rmSync(notRepo, { recursive: true, force: true });
  });
});
