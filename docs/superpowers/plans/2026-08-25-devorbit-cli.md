# DevOrbit CLI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship `/packages/cli` (`devorbit` bin) with `auth login` + `scan [--ci]`, backed by two new web endpoints `/api/v1/auth/verify` and `/api/v1/scan/local`.

**Architecture:** CLI parses `git diff HEAD`, filters junk/binary/lockfile/.env files, drops files containing known secret patterns, POSTs remaining patches to the web API. Web route authenticates via existing Bearer-PAT support (`requireUser`), checks org membership, pulls active guardrails from DB, evaluates diffs through LiteLLM (deterministic secret-pattern fallback when LLM down), returns structured violations. CI gating happens CLI-side.

**Tech Stack:** TypeScript ESM (NodeNext), commander + @clack/prompts + chalk (only new runtime deps), bun test, Next.js App Router route handlers, Drizzle/db package, zod.

**Spec:** Task 129 brief (DevOrbit CLI — local guardrail scanning). Coordination note: another agent owns incomplete Task 128 (`/api/v1/*` namespace) — our two routes are additive; rebase if conflicts appear.

## Global Constraints

- Bun 1.4 workspaces; tests are **bun test** with `bun:test` imports; CLI tests in `packages/cli/tests/`, web tests in `apps/web/tests/`.
- New package: name `@devorbyx/cli`, `"type": "module"`, NodeNext resolution (`.js` import suffixes), Node ≥ 20, bin → compiled `dist/index.js`.
- Runtime deps limited to: `commander@^12`, `@clack/prompts@^0.11`, `chalk@^5`. Nothing else.
- Severity vocabulary: DB/API use `info | warning | strict` **only** (no "critical" value exists). CLI renders strict=`CRITICAL`(red), warning=`WARNING`(yellow), info=`INFO`(cyan), clean=green. `--ci` exits 1 iff `summary.strict > 0`; API/network failure exits 1 in `--ci` (fail closed).
- Config: `~/.devorbit/config.json` chmod 600, dir chmod 700. Dir overridable via `DEVORBIT_CONFIG_DIR` (testability).
- Payload limits: ≤200 files, patch ≤64KB/file, ≤1MB total; never transmit files whose added lines match secret patterns; always skip `.env*`, lockfiles, minified, sourcemaps, binary extensions.
- Every commit passes prettier/lint-staged (husky). Conventional commits.

## File Structure

```
packages/cli/
  package.json              # @devorbyx/cli, bin devorbit
  tsconfig.json             # NodeNext, outDir dist
  src/index.ts              # commander wiring
  src/types.ts              # re-export LocalScan types
  src/utils/config.ts       # load/save config, perms
  src/utils/secrets.ts      # secret patterns + detector
  src/utils/git.ts          # branch, diff, parse, pre-flight filter
  src/utils/api.ts          # apiFetch wrapper
  src/commands/auth.ts      # login
  src/commands/scan.ts      # scan [--ci]
  src/render.ts             # colored output
  tests/{config,git,auth,scan}.test.ts
packages/shared-types/
  src/local-scan.ts         # LocalScanResponse/Violation types (shared CLI↔API)
  src/index.ts              # + export
apps/web/src/app/api/v1/
  auth/verify/route.ts
  scan/local/route.ts
apps/web/tests/
  cli-auth-verify.test.ts
  local-scan-api.test.ts
```

---

### Task 1: Scaffold packages/cli

**Files:**

- Create: `packages/cli/package.json`, `packages/cli/tsconfig.json`, `packages/cli/src/index.ts`
- Modify: `packages/shared-types/src/local-scan.ts` (new), `packages/shared-types/src/index.ts`

- [ ] **Step 1: Create package skeleton**

`packages/cli/package.json`:

```json
{
  "name": "@devorbyx/cli",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "bin": { "devorbit": "./dist/index.js" },
  "main": "./src/index.ts",
  "scripts": {
    "build": "tsc",
    "typecheck": "tsc --noEmit",
    "lint": "eslint .",
    "test": "bun test"
  },
  "dependencies": {
    "@clack/prompts": "^0.11.0",
    "chalk": "^5.4.0",
    "commander": "^12.1.0"
  },
  "devDependencies": {
    "@devorbyx/configs": "*",
    "@types/bun": "^1.2.0",
    "typescript": "^5.7.0"
  }
}
```

`packages/cli/tsconfig.json`:

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "Node16",
    "moduleResolution": "Node16",
    "outDir": "dist",
    "rootDir": "src",
    "strict": true,
    "skipLibCheck": true,
    "declaration": false,
    "esModuleInterop": true
  },
  "include": ["src"]
}
```

`packages/cli/src/index.ts` (placeholder, wired fully in Tasks 6/8):

```ts
#!/usr/bin/env node
console.log("devorbit scaffold");
```

Shared types — `packages/shared-types/src/local-scan.ts`:

```ts
export type GuardrailSeverityValue = "info" | "warning" | "strict";

export interface LocalScanViolation {
  guardrailId: string | null;
  guardrailName: string;
  severity: GuardrailSeverityValue;
  file: string;
  line: number | null;
  message: string;
}

export interface LocalScanSkippedFile {
  path: string;
  reason: string;
}

export interface LocalScanResponse {
  engine: "ai" | "heuristic-fallback" | "none";
  clean: boolean;
  summary: { strict: number; warning: number; info: number };
  violations: LocalScanViolation[];
  scannedFiles: number;
  skippedFiles: LocalScanSkippedFile[];
}
```

Add `export * from "./local-scan";` to `packages/shared-types/src/index.ts`. Check `apps/web/package.json` — if `@devorbyx/shared-types` missing from deps, add `"@devorbyx/shared-types": "*"`. Add same dep to `packages/cli/package.json`.

- [ ] **Step 2: Install + verify**
      Run: `bun install` at root, then `cd packages/cli && bun run build && bun run typecheck`.
      Expected: builds clean, `dist/index.js` runs printing scaffold line.

- [ ] **Step 3: Commit**

```bash
git add packages/cli packages/shared-types apps/web/package.json
git commit -m "feat(cli): scaffold @devorbyx/cli package with shared scan types"
```

---

### Task 2: Config util (perms!)

**Files:**

- Create: `packages/cli/src/utils/config.ts`
- Test: `packages/cli/tests/config.test.ts`

**Interfaces:** Produces `loadConfig(): Partial<CliConfig>`, `saveConfig(cfg: CliConfig): void`, `resolveBaseUrl(flag?: string): string`. Type `CliConfig { token: string; orgId?: string; baseUrl: string }`.

- [ ] **Step 1: Write failing test**

```ts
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
```

- [ ] **Step 2: Run, verify fails** — `cd packages/cli && bun test tests/config.test.ts` → FAIL (module not found).

- [ ] **Step 3: Implement**

```ts
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface CliConfig {
  token: string;
  orgId?: string;
  baseUrl: string;
}

export const DEFAULT_BASE_URL = "http://localhost:3000";

export function configDir(): string {
  return process.env.DEVORBIT_CONFIG_DIR ?? join(homedir(), ".devorbit");
}

function configFile(): string {
  return join(configDir(), "config.json");
}

export function loadConfig(): Partial<CliConfig> {
  try {
    return JSON.parse(readFileSync(configFile(), "utf8"));
  } catch {
    return {};
  }
}

export function saveConfig(cfg: CliConfig): void {
  mkdirSync(configDir(), { recursive: true });
  chmodSync(configDir(), 0o700);
  writeFileSync(configFile(), JSON.stringify(cfg, null, 2) + "\n", { mode: 0o600 });
  chmodSync(configFile(), 0o600);
}

export function resolveBaseUrl(flag?: string): string {
  return flag ?? process.env.DEVORBIT_BASE_URL ?? loadConfig().baseUrl ?? DEFAULT_BASE_URL;
}
```

- [ ] **Step 4: Run, verify passes.** Same command → PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/cli
git commit -m "feat(cli): config storage with restrictive permissions"
```

---

### Task 3: Secrets util

**Files:**

- Create: `packages/cli/src/utils/secrets.ts`
- Test: `packages/cli/tests/git.test.ts` (secret sections live here alongside filter tests)

**Interfaces:** Produces `findSecrets(text: string): string[]` (labels), `containsSecret(text: string): boolean`.

Mirrors `COMMON_SECRET_PATTERNS` from `apps/web/src/lib/security/guardrail-logger.ts:43-86` (copy — apps aren't importable from packages; accepted duplication, keep lists in sync).

- [ ] **Step 1: Write failing test** (create `tests/git.test.ts`)

```ts
import { describe, expect, it } from "bun:test";
import { findSecrets } from "../src/utils/secrets.js";

describe("findSecrets", () => {
  it.each([
    ["github token", "const t = 'ghp_AbCdEf1234567890AbCdEf';"],
    ["openai key", "key = 'sk-proj-abc123def456ghi789jkl'"],
    ["anthropic key", "'sk-ant-api03-abcdef123456789abcdef'"],
    ["stripe key", "stripe_key = 'sk_live_abcdefghijklmnop'"],
    ["aws access key", "id: AKIAIOSFODNN7EXAMPLE"],
    ["jwt", "auth: eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.SflKxwRJSMeKKF2QT4fwpMeJ"],
    ["hardcoded credential", 'password = "sup3rs3cretvalue"'],
  ])("detects %s", (_label, text) => {
    expect(findSecrets(text).length).toBeGreaterThan(0);
  });

  it("ignores benign code", () => {
    expect(findSecrets("const retries = config.maxRetries ?? 3;")).toEqual([]);
  });
});
```

- [ ] **Step 2: Run, verify fails.** `cd packages/cli && bun test tests/git.test.ts` → FAIL.

- [ ] **Step 3: Implement**

```ts
export const SECRET_PATTERNS: ReadonlyArray<{ label: string; re: RegExp }> = [
  { label: "private key", re: /-----BEGIN[ A-Z]*PRIVATE KEY-----/ },
  { label: "github token", re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { label: "openai key", re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/ },
  { label: "anthropic key", re: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/ },
  { label: "stripe key", re: /\b[sr]k_(?:live|test)_[A-Za-z0-9]{10,}\b/ },
  { label: "aws access key", re: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: "slack webhook", re: /https:\/\/hooks\.slack\.com\/services\/\S+/ },
  { label: "jwt", re: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ },
];

export const SENSITIVE_ASSIGNMENT =
  /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token|client[_-]?secret)\b\s*[:=]\s*["'][^"']{8,}["']/i;

export function findSecrets(text: string): string[] {
  const hits = SECRET_PATTERNS.filter((p) => p.re.test(text)).map((p) => p.label);
  if (SENSITIVE_ASSIGNMENT.test(text)) hits.push("hardcoded credential");
  return hits;
}

export function containsSecret(text: string): boolean {
  return findSecrets(text).length > 0;
}
```

- [ ] **Step 4: Run, verify passes.**

- [ ] **Step 5: Commit**

```bash
git add packages/cli
git commit -m "feat(cli): client-side secret detection before upload"
```

---

### Task 4: Git utils + pre-flight filter

**Files:**

- Create: `packages/cli/src/utils/git.ts`
- Modify/Test: `packages/cli/tests/git.test.ts`

**Interfaces:** Produces `getBranch(cwd?): string`, `getDiff(cwd?): string`, `parseDiff(diff): DiffFile[]`, `preparePayload(files, opts?): PreparedScan` where `DiffFile = { path: string; patch: string }`, `PreparedScan = { files: DiffFile[]; skippedFiles: { path: string; reason: string[] }[]; truncated: boolean }`.

- [ ] **Step 1: Write failing tests** (append to `tests/git.test.ts`)

```ts
import { parseDiff, preparePayload } from "../src/utils/git.js";

const DIFF = [
  "diff --git a/app.ts b/app.ts",
  "index 111..222 100644",
  "--- a/app.ts",
  "+++ b/app.ts",
  "+const a = 1;",
  "diff --git a/.env b/.env",
  "--- a/.env",
  "+++ b/.env",
  "+SECRET_KEY=whatever",
  "diff --git a/pkg-lock.json b/pkg-lock.json",
  "--- a/pkg-lock.json",
  "+++ b/pkg-lock.json",
  "+{}",
  "diff --git a/logo.png b/logo.png",
  "Binary files a/logo.png and b/logo.png differ",
].join("\n");

describe("parseDiff", () => {
  it("splits into per-file entries", () => {
    const files = parseDiff(DIFF);
    expect(files.map((f) => f.path)).toEqual(["app.ts", ".env", "pkg-lock.json", "logo.png"]);
  });
});

describe("preparePayload", () => {
  it("filters .env, lockfiles, binaries; keeps clean code", () => {
    const { files, skippedFiles } = preparePayload(parseDiff(DIFF));
    expect(files.map((f) => f.path)).toEqual(["app.ts"]);
    expect(skippedFiles.map((s) => s.path)).toEqual([".env", "pkg-lock.json", "logo.png"]);
  });

  it("drops files whose added lines contain secrets", () => {
    const leaky = parseDiff(
      "diff --git a/k.ts b/k.ts\n--- a/k.ts\n+++ b/k.ts\n+const tok = 'ghp_AbcDefGhiJklmnopqr12345';"
    );
    const { files, skippedFiles } = preparePayload(leaky);
    expect(files).toHaveLength(0);
    expect(skippedFiles[0].reason.join()).toContain("possible secret");
  });

  it("marks truncation past total budget", () => {
    const big = Array.from({ length: 3 }, (_, i) => ({
      path: `f${i}.ts`,
      patch: "+" + "x".repeat(600_000),
    }));
    const { files, truncated } = preparePayload(big as any, { maxTotalChars: 1_000_000 });
    expect(files.length).toBeLessThan(3);
    expect(truncated).toBe(true);
  });
});
```

- [ ] **Step 2: Run, verify fails.**

- [ ] **Step 3: Implement**

```ts
import { execFileSync } from "node:child_process";
import { findSecrets } from "./secrets.js";

function sh(args: string[], cwd: string = process.cwd()): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}

export function getBranch(cwd?: string): string {
  return sh(["rev-parse", "--abbrev-ref", "HEAD"], cwd).trim();
}

export function getDiff(cwd?: string): string {
  return sh(["diff", "HEAD", "--no-color"], cwd);
}

export interface DiffFile {
  path: string;
  patch: string;
}

export function parseDiff(diff: string): DiffFile[] {
  const files: DiffFile[] = [];
  for (const chunk of diff.split(/^diff --git /m).slice(1)) {
    const m = chunk.match(/^a\/(.+?) b\//);
    if (!m) continue;
    files.push({ path: m[1].trim(), patch: chunk });
  }
  return files;
}

const SKIP_EXT =
  /\.(png|jpe?g|gif|ico|webp|avif|svgz|woff2?|ttf|eot|otf|pdf|zip|gz|tgz|bz2|7z|mp4|mov|avi|webm|mp3|wav|dmg|exe|dll|so|dylib|node|wasm|min\.js|min\.css|map)$/i;
const SKIP_PATH =
  /(^|\/)(package-lock\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb|bun\.lock|composer\.lock|Gemfile\.lock|poetry\.lock|Cargo\.lock|Pipfile\.lock|\.env|\.env\.[^/]+)$/;

export interface PreparedScan {
  files: DiffFile[];
  skippedFiles: { path: string; reason: string[] }[];
  truncated: boolean;
}

export function preparePayload(
  files: DiffFile[],
  opts: { maxFileChars?: number; maxTotalChars?: number; maxFiles?: number } = {}
): PreparedScan {
  const maxFileChars = opts.maxFileChars ?? 64_000;
  const maxTotalChars = opts.maxTotalChars ?? 1_000_000;
  const maxFiles = opts.maxFiles ?? 200;
  const out: PreparedScan = { files: [], skippedFiles: [], truncated: false };
  let total = 0;

  for (const f of files) {
    if (out.files.length >= maxFiles) {
      out.truncated = true;
      break;
    }
    if (SKIP_EXT.test(f.path) || SKIP_PATH.test(f.path)) {
      out.skippedFiles.push({ path: f.path, reason: ["ignored file type"] });
      continue;
    }
    if (/^Binary files /.test(f.patch)) {
      out.skippedFiles.push({ path: f.path, reason: ["binary"] });
      continue;
    }
    const addedLines = f.patch.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++"));
    const secretHits = [...new Set(addedLines.flatMap((l) => findSecrets(l)))];
    if (secretHits.length > 0) {
      out.skippedFiles.push({
        path: f.path,
        reason: [`possible secret: ${secretHits.join(", ")}`],
      });
      continue;
    }
    if (f.patch.length > maxFileChars) {
      out.skippedFiles.push({ path: f.path, reason: ["file too large"] });
      continue;
    }
    if (total + f.patch.length > maxTotalChars) {
      out.truncated = true;
      break;
    }
    total += f.patch.length;
    out.files.push(f);
  }
  return out;
}
```

- [ ] **Step 4: Run, verify passes.** Also confirm Task 3 tests still green.

- [ ] **Step 5: Commit**

```bash
git add packages/cli
git commit -m "feat(cli): git diff parsing and upload pre-flight filtering"
```

---

### Task 5: API client + `GET /api/v1/auth/verify`

**Files:**

- Create: `packages/cli/src/utils/api.ts`
- Create: `apps/web/src/app/api/v1/auth/verify/route.ts`
- Test: `packages/cli/tests/auth.test.ts` (ApiError-on-network-failure case), `apps/web/tests/cli-auth-verify.test.ts`

**Interfaces:** CLI gets `apiFetch(cfg, path, init?): Promise<T>` + `ApiError { status, message }`. Route produces `{ valid: true, user: { id, email, name }, orgs: { id, name, role }[] }`.

Before coding: read `apps/web/src/lib/pat.ts`, `apps/web/src/lib/auth-utils.ts` (exact `requireUser`/`createUnauthorizedResponse` signatures), `apps/web/src/lib/rbac.ts` (table import paths/column names — confirm `organizationId` vs `orgId`), and skim `apps/web/node_modules/next/dist/docs/` for breaking changes affecting route handlers.

- [ ] **Step 1: CLI api client**

```ts
export interface AuthedTarget {
  token: string;
  baseUrl: string;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

export async function apiFetch<T = unknown>(
  target: AuthedTarget,
  path: string,
  init?: RequestInit
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${target.baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${target.token}`,
        "Content-Type": "application/json",
        ...init?.headers,
      },
    });
  } catch {
    throw new ApiError(0, `Cannot reach DevOrbit at ${target.baseUrl}`);
  }
  if (res.status === 401 || res.status === 403) {
    throw new ApiError(res.status, "Not authorized — run `devorbit auth login` with a valid token");
  }
  if (!res.ok) throw new ApiError(res.status, `DevOrbit API error (${res.status})`);
  return (await res.json()) as T;
}
```

Add unit case in `packages/cli/tests/auth.test.ts`: `ApiError(0)` thrown when fetch rejects (spyOn global fetch, mockRejectedValue).

- [ ] **Step 2: Write failing web test** — open `apps/web/tests/pat-auth-api.test.ts` FIRST and copy its harness (PAT seeding + db mocks) exactly. Cases:

```ts
// Reuse harness from pat-auth-api.test.ts (seed PAT row via createPersonalAccessToken-style insert against mocked db).
describe("GET /api/v1/auth/verify", () => {
  it("401 without credentials", async () => {
    const res = await GET(new Request("http://localhost/api/v1/auth/verify"));
    expect(res.status).toBe(401);
  });

  it("200 with valid PAT returns user + org memberships", async () => {
    // seed raw token + user + org membership rows in mocked db (same helpers as pat-auth-api.test.ts)
    const res = await GET(
      new Request("http://localhost/api/v1/auth/verify", {
        headers: { Authorization: `Bearer ${rawToken}` },
      })
    );
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.valid).toBe(true);
    expect(body.user.email).toBeDefined();
    expect(Array.isArray(body.orgs)).toBe(true);
    expect(body.orgs[0]).toMatchObject({
      id: expect.any(String),
      name: expect.any(String),
      role: expect.any(String),
    });
  });
});
```

- [ ] **Step 3: Run, verify fails** (404 — route missing).

- [ ] **Step 4: Implement route** (imports mirrored from `lib/rbac.ts`):

```ts
import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { db } from "@/lib/db"; // mirror import style of sibling routes
import { organizations, organizationMembers } from "<schema import path used by rbac.ts>";
import { requireUser, createUnauthorizedResponse } from "@/lib/auth-utils";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const session = await requireUser(req);
  if (!session) return createUnauthorizedResponse();

  try {
    const orgs = await db
      .select({ id: organizations.id, name: organizations.name, role: organizationMembers.role })
      .from(organizationMembers)
      .innerJoin(organizations, eq(organizationMembers.organizationId, organizations.id))
      .where(eq(organizationMembers.userId, session.user.id));

    return NextResponse.json({
      valid: true,
      user: { id: session.user.id, email: session.user.email, name: session.user.name },
      orgs,
    });
  } catch (error) {
    console.error("[/api/v1/auth/verify]", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
```

Adjust table/column names to actual schema (verification step above).

- [ ] **Step 5: Run web test → PASS.** Then `cd apps/web && bun run typecheck`.

- [ ] **Step 6: Commit**

```bash
git add packages/cli apps/web
git commit -m "feat(web): add /api/v1/auth/verify endpoint for CLI token check"
```

---

### Task 6: CLI `auth login`

**Files:**

- Modify: `packages/cli/src/commands/auth.ts` (new), `packages/cli/src/index.ts`
- Test: `packages/cli/tests/auth.test.ts`

**Interfaces:** `runLogin(opts: { token?: string; org?: string; baseUrl?: string }, io: Io): Promise<number>` where `Io = { log(m: string): void; warn(m: string): void }`. Returns exit code. Consumes Task 2 config + Task 5 apiFetch.

- [ ] **Step 1: Write failing test** (append)

```ts
// DEVORBIT_CONFIG_DIR setup identical to tests/config.test.ts beforeEach/afterEach
describe("runLogin", () => {
  let fetchSpy: any;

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
```

- [ ] **Step 2: Run, verify fails.**

- [ ] **Step 3: Implement**

```ts
import * as p from "@clack/prompts";
import { ApiError, apiFetch } from "../utils/api.js";
import { resolveBaseUrl, saveConfig } from "../utils/config.js";

interface VerifyResponse {
  valid: boolean;
  user: { email: string; name?: string | null };
  orgs: { id: string; name: string; role: string }[];
}

export interface Io {
  log(m: string): void;
  warn(m: string): void;
}

export async function runLogin(
  opts: { token?: string; org?: string; baseUrl?: string },
  io: Io
): Promise<number> {
  let token = opts.token;
  if (!token) {
    token = await p.password({ message: "Paste your personal access token (do_pat_…)" });
    if (p.isCancel(token)) {
      p.cancel("Cancelled");
      return 1;
    }
  }

  const baseUrl = resolveBaseUrl(opts.baseUrl);
  const s = p.spinner();
  s.start("Verifying token…");
  try {
    const res = await apiFetch<VerifyResponse>({ token, baseUrl }, "/api/v1/auth/verify");
    const orgId = opts.org ?? res.orgs[0]?.id;
    saveConfig({ token, orgId, baseUrl });
    s.stop(`Authenticated as ${res.user.email}`);
    for (const o of res.orgs)
      io.log(`  • ${o.name} — ${o.role}${o.id === orgId ? "  (default)" : ""}`);
    if (!orgId) io.warn("No organizations found — `devorbit scan` will need --org <id>");
    return 0;
  } catch (e) {
    s.stop("Failed");
    io.warn(e instanceof ApiError ? e.message : String(e));
    return 1;
  }
}
```

Wire in `src/index.ts`:

```ts
#!/usr/bin/env node
import { Command } from "commander";
import { runLogin } from "./commands/auth.js";

const program = new Command();
program.name("devorbit").description("DevOrbit CLI — local guardrail scans").version("0.1.0");

program
  .command("auth login")
  .description("Authenticate with a personal access token")
  .option("--token <token>", "supply token non-interactively")
  .option("--org <orgId>", "default organization id")
  .option("--base-url <url>")
  .action(async (opts) =>
    process.exit(await runLogin(opts, { log: console.log, warn: console.error }))
  );

program.parseAsync(process.argv);
```

- [ ] **Step 4: Run, verify passes.** Build (`bun run build`) so bin stays current.

- [ ] **Step 5: Commit**

```bash
git add packages/cli
git commit -m "feat(cli): auth login command"
```

---

### Task 7: `POST /api/v1/scan/local` (server evaluation)

**Files:**

- Create: `apps/web/src/app/api/v1/scan/local/route.ts`
- Create: `apps/web/src/lib/security/scan-secrets.ts` (server-side secret detector mirroring CLI patterns)
- Test: `apps/web/tests/local-scan-api.test.ts`

**Interfaces:** Consumes `LocalScanResponse` from `@devorbyx/shared-types`, `requireUser`, `getUserOrgRole`/`hasRequiredRole` (rbac), `guardrails` table, `logGuardrailViolations` (guardrail-logger). Produces the `LocalScanResponse` JSON body.

Pre-work verification: open `apps/web/src/lib/security/guardrail-logger.ts` — if `pullRequestNumber` is required in its input interface, change it to optional (`pullRequestNumber?: number`) and thread `pullRequestNumber ?? null` into the insert (existing PR-review caller unaffected).

- [ ] **Step 1: Write failing tests** (reuse pat-auth-api.test.ts harness for PAT seeding + db mocks; spyOn global fetch for LLM):

Cases:

1. `401` no auth → status 401
2. `400` malformed body (`{}`) → status 400, `{error:"Validation failed"}`
3. `403` valid PAT, user not member of orgId
4. `200` member, org has zero active guardrails → `{engine:"none", clean:true, violations:[]}`
5. `200` member + active guardrail + LLM fetch returns chat completion containing JSON `{"violations":[{"file":"a.ts","line":3,"message":"hardcoded key","severity":"strict"}]}` → body `engine:"ai"`, `summary.strict===1`, `clean===false`
6. LLM fetch rejects + patch contains `ghp_…` token in added line → `engine:"heuristic-fallback"`, strict violation mentioning secret
7. LLM rejects + benign patch → `engine:"heuristic-fallback"`, `clean:true`

- [ ] **Step 2: Run, verify fails** (404).

- [ ] **Step 3: Implement**

Route handler:

````ts
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { NextResponse } from "next/server";
import type {
  GuardrailSeverityValue,
  LocalScanResponse,
  LocalScanViolation,
} from "@devorbyx/shared-types";
import { db } from "@/lib/db"; // mirror sibling routes
import { guardrails } from "<schema import path used elsewhere>";
import { createUnauthorizedResponse, requireUser } from "@/lib/auth-utils";
import { getUserOrgRole, hasRequiredRole } from "@/lib/rbac";
import { logGuardrailViolations } from "@/lib/security/guardrail-logger";
import { findSecrets } from "@/lib/security/scan-secrets";

export const dynamic = "force-dynamic";

const scanSchema = z
  .object({
    orgId: z.string().uuid(),
    branch: z.string().max(255).optional(),
    files: z
      .array(z.object({ path: z.string().min(1).max(1024), patch: z.string().max(80_000) }))
      .max(200),
    skippedFiles: z
      .array(z.object({ path: z.string(), reason: z.unknown() }))
      .max(500)
      .optional(),
  })
  .strict();

async function evaluateWithAi(specs, files) {
  const proxyUrl = process.env.LITELLM_PROXY_URL ?? "http://localhost:4000";
  const masterKey = process.env.LITELLM_MASTER_KEY;
  if (!masterKey) throw new Error("LITELLM_MASTER_KEY not configured");

  const res = await fetch(`${proxyUrl}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${masterKey}` },
    body: JSON.stringify({
      model: process.env.LITELLM_MODEL ?? "gpt-4o-mini", // ponytail: model pinned via env; adjust per deployment
      temperature: 0,
      messages: [
        {
          role: "system",
          content:
            'You enforce a software team\'s guardrails on code diffs. Respond ONLY with JSON: {"violations":[{"file":"<path>","line":<number|null>,"message":"<why>","severity":"info"|"warning"|"strict"}]} using only the given guardrails and their severities. No markdown fences.',
        },
        {
          role: "user",
          content: JSON.stringify({
            guardrails: specs,
            diff: files
              .map((f) => `--- FILE: ${f.path}\n${f.patch}`)
              .join("\n\n")
              .slice(0, 120_000),
          }),
        },
      ],
    }),
  });
  if (!res.ok) throw new Error(`LLM responded ${res.status}`);

  const data = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  const content = data.choices?.[0]?.message?.content ?? "";
  const parsed = JSON.parse(
    content.replace(/^```(?:json)?\s*/m, "").replace(/\s*```\s*$/m, "")
  ) as {
    violations?: { file?: string; line?: number | null; message?: string; severity?: string }[];
  };

  return (parsed.violations ?? [])
    .filter((v) => v.file && v.message && SEVERITIES.includes(v.severity as GuardrailSeverityValue))
    .map((v) => ({
      guardrailId: null,
      guardrailName: "AI review",
      severity: v.severity as GuardrailSeverityValue,
      file: v.file!,
      line: typeof v.line === "number" ? v.line : null,
      message: v.message!,
    }));
}

function heuristicCheck(files) {
  const out: LocalScanViolation[] = [];
  for (const f of files) {
    const added = f.patch.split("\n").filter((l) => l.startsWith("+") && !l.startsWith("+++"));
    added.forEach((line, i) => {
      for (const label of findSecrets(line)) {
        out.push({
          guardrailId: null,
          guardrailName: `Secret detected (${label})`,
          severity: "strict",
          file: f.path,
          line: i + 1,
          message: `Possible ${label} in added code`,
        });
      }
    });
  }
  return out;
}

function emptyResult(scannedFiles, skippedFiles) {
  return {
    engine: "none",
    clean: true,
    summary: { strict: 0, warning: 0, info: 0 },
    violations: [],
    scannedFiles,
    skippedFiles,
  };
}

export async function POST(req: Request) {
  const session = await requireUser(req);
  if (!session) return createUnauthorizedResponse();

  const parsed = scanSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Validation failed", details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  const { orgId, branch, files, skippedFiles } = parsed.data;

  try {
    const role = await getUserOrgRole(session.user.id, orgId);
    if (!hasRequiredRole(role, "viewer")) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const rails = await db
      .select()
      .from(guardrails)
      .where(
        and(eq(guardrails.orgId, orgId), eq(guardrails.isActive, true), isNull(guardrails.repoId))
      );
    if (rails.length === 0) return NextResponse.json(emptyResult(files.length, skippedFiles ?? []));

    let violations: LocalScanViolation[];
    let engine: LocalScanResponse["engine"] = "ai";
    try {
      violations = await evaluateWithAi(
        rails.map((g) => ({
          id: g.id,
          name: g.name,
          severity: g.severity,
          description: g.description,
        })),
        files
      );
    } catch (e) {
      console.warn("[/api/v1/scan/local] AI unavailable, falling back to heuristics:", e);
      violations = heuristicCheck(files);
      engine = "heuristic-fallback";
    }

    const summary = {
      strict: violations.filter((v) => v.severity === "strict").length,
      warning: violations.filter((v) => v.severity === "warning").length,
      info: violations.filter((v) => v.severity === "info").length,
    };
    const result: LocalScanResponse = {
      engine,
      clean: violations.length === 0,
      summary,
      violations,
      scannedFiles: files.length,
      skippedFiles: (skippedFiles ?? []).map((s) => ({ path: s.path, reason: String(s.reason) })),
    };

    // Best-effort audit trail; never blocks the scan result.
    try {
      await logGuardrailViolations(
        violations.map((v) => ({
          orgId,
          filePath: v.file,
          message: `[local${branch ? `:${branch}` : ""}] ${v.message}`,
          severity: v.severity,
          metadata: { source: "cli-local-scan", guardrailName: v.guardrailName },
        }))
      );
    } catch (e) {
      console.warn("[/api/v1/scan/local] violation logging failed:", e);
    }

    return NextResponse.json(result);
  } catch (error) {
    console.error("[/api/v1/scan/local]", error);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
````

Notes for implementer:

- `logGuardrailViolations` input shape: adapt field names to the actual interface in guardrail-logger.ts; make `pullRequestNumber` optional per pre-work note.
- DB-mock tests: the chainable `db.select()` mock must dispatch on table identity — `guardrails` query returns rails rows, membership query returns viewer row. Follow pat-auth-api.test.ts conventions.
- For LLM-success test: `spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: '{"violations":[…]}' } }] }), { status: 200 }))`.
- `SEVERITIES: GuardrailSeverityValue[] = ["info","warning","strict"]` constant at module top.

- [ ] **Step 4: Run web tests → PASS.** `cd apps/web && bun run typecheck && bun run lint`.

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "feat(web): add /api/v1/scan/local endpoint with AI + heuristic guardrail evaluation"
```

---

### Task 8: CLI `scan [--ci]` + rendering — THE EXIT-CODE TEST

**Files:**

- Create: `packages/cli/src/types.ts`, `packages/cli/src/render.ts`, `packages/cli/src/commands/scan.ts`
- Modify: `packages/cli/src/index.ts`
- Test: `packages/cli/tests/scan.test.ts`

**Interfaces:** `runScan(opts: { ci?: boolean; org?: string; baseUrl?: string; cwd?: string }, io: ScanIo): Promise<void>` where `ScanIo = { log(m): void; err(m): void; exit(code): void; isTTY: boolean }`. Consumes config/git/api utils + `LocalScanResponse`.

- [ ] **Step 1: Write failing test** (full file — this is the brief's acceptance test):

```ts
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
```

- [ ] **Step 2: Run, verify fails.**

- [ ] **Step 3: Implement**

`src/types.ts`:

```ts
export type { LocalScanResponse, LocalScanViolation } from "@devorbyx/shared-types";
```

`src/render.ts`:

```ts
import chalk from "chalk";
import type { LocalScanResponse } from "./types.js";

const LABEL = {
  strict: ["CRITICAL", chalk.red],
  warning: ["WARNING", chalk.yellow],
  info: ["INFO", chalk.cyan],
} as const;

export function renderResult(r: LocalScanResponse, log: (m: string) => void): void {
  for (const v of r.violations) {
    const [label, color] = LABEL[v.severity] ?? LABEL.info;
    log(
      `${color(`[${label}]`)} ${v.file}${v.line != null ? `:${v.line}` : ""} — ${v.message} (${v.guardrailName})`
    );
  }
  if (r.skippedFiles.length > 0) {
    log("");
    for (const s of r.skippedFiles) log(chalk.dim(`  skipped ${s.path} (${s.reason})`));
  }
  log("");
  if (r.clean) log(chalk.green("✔ Clean — no guardrail violations."));
  else
    log(
      chalk.red(
        `✖ ${r.summary.strict} critical · ${r.summary.warning} warning · ${r.summary.info} info`
      )
    );
  if (r.engine === "heuristic-fallback")
    log(chalk.yellow("⚠ AI evaluation unavailable — deterministic checks only."));
}
```

`src/commands/scan.ts`:

```ts
import * as p from "@clack/prompts";
import { apiFetch } from "../utils/api.js";
import { loadConfig, resolveBaseUrl } from "../utils/config.js";
import { getBranch, getDiff, parseDiff, preparePayload } from "../utils/git.js";
import { renderResult } from "../render.js";
import type { LocalScanResponse } from "../types.js";

export interface ScanIo {
  log(m: string): void;
  err(m: string): void;
  exit(code: number): void;
  isTTY: boolean;
}

export async function runScan(
  opts: { ci?: boolean; org?: string; baseUrl?: string; cwd?: string },
  io: ScanIo
): Promise<void> {
  const cfg = loadConfig();
  if (!cfg.token) {
    io.err("Not authenticated. Run: devorbit auth login");
    io.exit(1);
    return;
  }
  if (!opts.org && !cfg.orgId) {
    io.err("No organization configured. Run: devorbit auth login --org <orgId>");
    io.exit(1);
    return;
  }

  let branch: string;
  let prepared: ReturnType<typeof preparePayload>;
  try {
    branch = getBranch(opts.cwd);
    prepared = preparePayload(parseDiff(getDiff(opts.cwd)));
  } catch {
    io.err("Not a git repository (or git unavailable).");
    io.exit(1);
    return;
  }

  const spin = opts.ci || !io.isTTY ? null : p.spinner();
  spin?.start(`Scanning ${prepared.files.length} changed file(s) on ${branch}…`);

  try {
    const result = await apiFetch<LocalScanResponse>(
      { token: cfg.token, baseUrl: resolveBaseUrl(opts.baseUrl) },
      "/api/v1/scan/local",
      {
        method: "POST",
        body: JSON.stringify({
          orgId: opts.org ?? cfg.orgId,
          branch,
          files: prepared.files,
          skippedFiles: prepared.skippedFiles,
        }),
      }
    );
    spin?.stop("Scan complete");
    renderResult(result, io.log);
    if (opts.ci && result.summary.strict > 0) io.exit(1);
  } catch (e) {
    spin?.stop("Failed");
    io.err(e instanceof Error ? e.message : String(e));
    io.exit(1); // fail closed — unverifiable state must block CI
  }
}
```

Full `src/index.ts` wiring:

```ts
#!/usr/bin/env node
import { Command } from "commander";
import { runLogin } from "./commands/auth.js";
import { runScan } from "./commands/scan.js";

const program = new Command();
program.name("devorbit").description("DevOrbit CLI — local guardrail scans").version("0.1.0");

program
  .command("auth login")
  .description("Authenticate with a personal access token")
  .option("--token <token>", "supply token non-interactively")
  .option("--org <orgId>", "default organization id")
  .option("--base-url <url>")
  .action(async (opts) =>
    process.exit(await runLogin(opts, { log: console.log, warn: console.error }))
  );

program
  .command("scan")
  .description("Scan uncommitted changes against your organization's guardrails")
  .option("--ci", "CI mode: no spinner, exit 1 on critical findings")
  .option("--org <orgId>")
  .option("--base-url <url>")
  .action(async (opts) =>
    runScan(opts, {
      log: console.log,
      err: console.error,
      exit: (c) => process.exit(c),
      isTTY: Boolean(process.stdout.isTTY),
    })
  );

program.parseAsync(process.argv);
```

- [ ] **Step 4: Run ALL cli tests → PASS** (`cd packages/cli && bun test`). Build: `bun run build`.

- [ ] **Step 5: Commit**

```bash
git add packages/cli
git commit -m "feat(cli): scan command with CI exit-code gating and colored output"
```

---

### Task 9: End-to-end verification + self-review

- [ ] **Step 1: Root quality gates**
      Run: `bun run lint && bun run typecheck && bun run test` at repo root (turbo fan-out).
      Expected: all green across new + existing packages.

- [ ] **Step 2: Manual npm-link smoke**

```bash
cd packages/cli && npm link
mkdir -p /tmp/devorbit-smoke && cd /tmp/devorbit-smoke && git init -q && git -c user.email=t@t -c user.name=t commit --allow-empty -qm init
echo "TODO fix" >> README.md
devorbit --help && devorbit scan --ci   # expect auth error → proves wiring; full loop needs web dev server running
```

If web dev server available (`bun dev` in apps/web + seeded user/PAT): run `devorbit auth login --token do_pat_…` then `devorbit scan` for true E2E.

- [ ] **Step 3: Self-review against spec**
- Deliverables present: bin `devorbit`, `auth login`, `scan [--ci]`, config perms 600/700, spinner suppressed in `--ci`, exit 1 on critical in CI ✓
- Pre-flight filters: binary/lock/minified/map/.env/size caps ✓; secrets never uploaded ✓
- Severity mapping strict→CRITICAL consistent across render + exit code ✓
- Placeholder scan: none ✓
- Type consistency: `LocalScanResponse` shared via shared-types ✓

## Known Risks / Decisions Locked

1. **Heuristic fallback when LLM down** — scan still returns results (deterministic secret checks only), flagged `engine:"heuristic-fallback"`. CI still gates on those. Alternative (hard 503) would brick CI on infra hiccups.
2. **Untracked files not scanned** — brief says "via git diff"; `git diff HEAD` covers staged+unstaged tracked changes only. Ceiling documented.
3. **Secret-pattern duplication CLI↔server** — accepted (~25 lines); consolidation candidate for a future shared package.
4. **Task 128 overlap** — additive routes under `/api/v1/`; rebase if that agent lands first.
5. **`logGuardrailViolations` interface tweak** — `pullRequestNumber` becomes optional; single-line, backward-compatible.
