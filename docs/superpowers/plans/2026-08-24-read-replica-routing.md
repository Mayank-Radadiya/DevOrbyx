# Read Replica Routing & Connection Pooling Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Conclude Epic 14 by adding explicit serverless-safe connection pool configuration and a CQRS-lite read/write split (`db` primary writer vs `readDb` read replica) in the Drizzle database package, routing heavy analytics queries to the replica.

**Architecture:** Two Drizzle clients exported from `packages/db` flow through the existing `@/db` re-export shim into the web app. The replica client falls back to the primary URL when `DATABASE_READ_URL` is unset, reusing the same underlying pool so local dev does not double connections. Heavy aggregate/analytics call sites swap to `readDb`; auth/RBAC/billing paths stay on the primary.

**Tech Stack:** Drizzle ORM (drizzle-orm/postgres-js), postgres.js driver, bun test.

**Spec:** Task 107 brief (Epic 14 — Platform Administration & Scaling): connection pooling config, `DATABASE_READ_URL` env var, two-client export, heavy-query rerouting, replication-lag governance (no billing/auth reads on replica).

## Global Constraints

- Pool limit explicitly configured: `max: 10`.
- `idle_timeout` configured to drop stale serverless connections.
- `prepare: false` retained on BOTH clients (PgBouncer transaction-mode compat — infra runs edoburu/pgbouncer :6432).
- Fallback: `DATABASE_READ_URL` unset or empty → replica client routes to `DATABASE_URL`.
- Governance: NO critical transactional logic (auth, rbac, pat, billing/usage Stripe credit checks, ai-actions) may use `readDb`. Only analytics/aggregate/history reads.
- Repo layout reality: DB package is `packages/db/src/index.ts` (NOT packages/database); web app under `apps/web/src/`; imports via `@/db` shim.
- Existing hot-reload pattern preserved: globalThis caching for connections in non-production.
- Working tree contains unrelated uncommitted changes from other tasks — stage ONLY files this task touches.
- Tests use bun:test in `packages/db/tests/`.

---

### Task 1: Connection pooling config + readDb client export

**Files:**

- Modify: `packages/db/src/index.ts`

**Interfaces:**

- Consumes: existing exports of `packages/db/src/index.ts` (`client`, `db`, schema re-exports) — all preserved.
- Produces: new exports `readClient: postgres.Sql` and `readDb` (Drizzle instance typed identically to `db`). Available app-wide via `@/db` and `@devorbyx/db`.

**Steps:**

- [ ] **Step 1: Refactor `packages/db/src/index.ts`**

Read current file first. Preserve every existing export and behavior except adding pool options + new clients. Target shape:

```ts
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

// Serverless-safe pool sizing: many horizontally scaled functions × small
// per-instance pools stays far below the database's max_connections.
const POOL_MAX = 10;
const IDLE_TIMEOUT_SEC = 20;

function createConnection(url: string) {
  return postgres(url, {
    prepare: false, // Required behind transaction-mode poolers (PgBouncer / Supavisor)
    max: POOL_MAX,
    idle_timeout: IDLE_TIMEOUT_SEC, // Drop stale connections from sleeping containers
    connect_timeout: 10,
  });
}

const primaryUrl =
  process.env.DATABASE_URL || "postgresql://devorbyx:devorbyx@localhost:5432/devorbyx";
// Read replica falls back to the primary when no replica is provisioned (local dev).
const readUrl = process.env.DATABASE_READ_URL || primaryUrl;

const globalForDb = globalThis as unknown as {
  conn?: postgres.Sql;
  readConn?: postgres.Sql;
};

export const client = globalForDb.conn ?? createConnection(primaryUrl);
// Reuse the primary pool when no distinct replica is configured.
export const readClient =
  globalForDb.readConn ?? (readUrl === primaryUrl ? client : createConnection(readUrl));

if (process.env.NODE_ENV !== "production") {
  globalForDb.conn = client;
  globalForDb.readConn = readClient;
}

export const db = drizzle(client, { schema });
export const readDb = drizzle(readClient, { schema });
```

Keep any additional existing exports (e.g., schema re-export lines) exactly as they are. If the existing file caches differently, adapt minimally — the contract is: explicit `max`/`idle_timeout`/`prepare:false`, both clients exported, fallback logic as above.

- [ ] **Step 2: Typecheck**

Run (in `packages/db`): `bun run typecheck`
Expected: PASS

- [ ] **Step 3: Run existing db tests (regression)**

Run (in `packages/db`): `bun test`
Expected: PASS (live-DB tests skip gracefully if no Postgres)

- [ ] **Step 4: Commit**

```bash
git add packages/db/src/index.ts
git commit -m "feat(db): connection pooling config and readDb replica client"
```

---

### Task 2: Replica fallback tests

**Files:**

- Test: `packages/db/tests/read-replica.test.ts`

**Interfaces:**

- Consumes: `client`, `readClient`, `db`, `readDb` from `../src` (Task 1).
- Produces: test coverage for acceptance criteria (two clients exist; fallback routes both to same DB).

**Steps:**

- [ ] **Step 1: Write test file**

Follow existing guard patterns in `packages/db/tests/db.test.ts` (isDbAvailable-style live-DB guard). Content:

```ts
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
    if (!process.env.DATABASE_URL && !process.env.DATABASE_READ_URL) {
      // No env at all: hardcoded default may still be running locally; try live check below.
    }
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
```

Adapt import path/style to match sibling test files if conventions differ. If `sql.options.host` is an array in the installed postgres.js version, compare element-wise (the JSON.stringify approach above handles arrays).

- [ ] **Step 2: Verify tests pass (and fail-meaningfully check)**

Run (in `packages/db`): `bun test tests/read-replica.test.ts`
Expected: PASS (4 tests)

Sanity: temporarily break Task 1 fallback (e.g. set `DATABASE_READ_URL=x` in the shell and confirm test 2 skips rather than fails), then unset. Do not commit the temporary change.

- [ ] **Step 3: Commit**

```bash
git add packages/db/tests/read-replica.test.ts
git commit -m "test(db): cover readDb fallback and dual-client export"
```

---

### Task 3: Route heavy queries to readDb

**Files:**

- Modify: `apps/web/src/lib/admin/telemetry.ts` (imports line ~2)
- Modify: `apps/web/src/app/api/orgs/[orgId]/metrics/route.ts` (:4 import, :60 query)
- Modify: `apps/web/src/app/api/orgs/[orgId]/metrics/top-repos/route.ts` (:4 import, :60 query)
- Modify: `apps/web/src/app/dashboard/[slug]/analytics/page.tsx` (:5 import; :91 and :148 aggregations ONLY)

**Interfaces:**

- Consumes: `readDb` from `@/db` (Task 1).
- Produces: analytics endpoints/dashboard reading via replica.

**Rules (binding):**

- telemetry.ts: swap `db` → `readDb` inside `fetchRawKpiMetrics`, `getRecentPlatformActivity`, `searchOrganizations` ONLY. If `db` still used elsewhere in file (e.g., helpers needing writes/fresh reads), keep both imports.
- metrics routes: swap the single aggregate query per route; `withRole` guards unchanged.
- dashboard page: swap ONLY the two `repoMetrics` aggregations (time series + top repos). Org lookup and orgMembership RBAC checks STAY on `db` (fresh reads).
- Do NOT touch any auth/rbac/pat/billing/ai-actions file.

**Steps:**

- [ ] **Step 1: Make the swaps**
- [ ] **Step 2: Grep governance check**

Run: `grep -rn "readDb" apps/web/src | grep -v node_modules`
Expected hits ONLY in: telemetry.ts, the two metrics routes, analytics page. Zero hits in lib/auth*, rbac, pat, billing, ai-actions.

- [ ] **Step 3: Typecheck + lint + tests (apps/web)**

Run (in `apps/web`): `bun run typecheck && bun run lint && bun test`
Expected: PASS. If pre-existing failures appear that are unrelated to this diff, report them verbatim — do not fix unrelated code.

- [ ] **Step 4: Commit**

```bash
git add apps/web/src/lib/admin/telemetry.ts "apps/web/src/app/api/orgs/[orgId]/metrics/route.ts" "apps/web/src/app/api/orgs/[orgId]/metrics/top-repos/route.ts" "apps/web/src/app/dashboard/[slug]/analytics/page.tsx"
git commit -m "feat(web): route heavy analytics queries through readDb replica"
```

---

### Task 4: .env.example documents DATABASE_READ_URL

**Files:**

- Modify: `.env.example`

**Interfaces:**

- Consumes: nothing. Produces: documented env var matching Task 1 parsing (empty value = fallback).

**Steps:**

- [ ] **Step 1: Add next to DATABASE_URL block (~line 32)**

```
# Read replica endpoint for heavy analytics queries (CQRS-lite read/write split).
# Falls back to DATABASE_URL when unset. NEVER point billing/auth-critical reads here.
DATABASE_READ_URL=
```

- [ ] **Step 2: Commit**

```bash
git add .env.example
git commit -m "chore(env): document DATABASE_READ_URL replica endpoint"
```

---

### Task 5: Full verification + push

**Steps:**

- [ ] **Step 1: Root-level verification**

Run (repo root): `bun run lint` and targeted tests `cd packages/db && bun test` plus `cd apps/web && bun test`
Expected: PASS (pre-existing unrelated failures reported verbatim, not fixed silently).

- [ ] **Step 2: Push**

```bash
git push origin auto/task-102-127-epic-8-observability-live-feed-dashboard
```
