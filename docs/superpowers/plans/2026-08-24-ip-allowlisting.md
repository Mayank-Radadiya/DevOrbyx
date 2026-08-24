# Enterprise IP Allowlisting Implementation Plan (Task 119, Epic 18)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Organization-level IP allowlisting — schema, owner UI, Redis-cached CIDR enforcement in the Next.js proxy layer, 403 on unauthorized networks.

**Architecture:** Owner-only settings page manages CIDR rules via API → API writes Postgres + invalidates Redis key `org:{orgId}:ips` → `src/proxy.ts` intercepts tenant paths (`/dashboard/{slug}/*`, `/api/orgs/{orgId}/*`), resolves slug→orgId via small cached lookup, evaluates client IP against cached CIDRs with `ipaddr.js` → deny = 403 (JSON for API paths, rewrite to `/network-denied` for pages). Non-tenant paths short-circuit. Fail-open on cache/DB errors.

**Tech Stack:** Next.js App Router + proxy.ts (Node runtime), Drizzle ORM (`packages/db`, single-file schema barrel), ioredis wrapper (`src/lib/redis-cache.ts`), ipaddr.js, zod, bun:test.

**Spec:** Task 119 brief — "Build Enterprise IP Allowlisting & Network Restrictions" (Epic 18 close-out).

## Global Constraints

- Repo reality overrides spec paths: middleware is `apps/web/src/proxy.ts`; dashboard param is `[slug]` not `[orgSlug]`; DB is `packages/db` single-file `src/schema.ts`.
- Reuse existing `getCache/setCache/invalidateCache` from `src/lib/redis-cache.ts` (proxy already runs Node runtime with ioredis imported transitively; `CacheRedisClient` interface keeps Upstash REST swap cheap later).
- Reuse `extractClientIp()` from `src/lib/rate-limit.ts`.
- Fail-open on cache/DB failure in enforcement path (matches maintenance/rate-limit precedent).
- First-rule self-lockout guard only (spec scope); delete-of-last-rule guard deliberately skipped.
- Tests are bun:test in `apps/web/tests/*.test.ts`.
- Shared files have unrelated WIP — stage only own hunks (`git apply --cached`) when committing.

---

### Task 1: Schema + migration

**Files:**

- Modify: `packages/db/src/schema.ts`

Append after existing tables (mirrors chat_sessions style): `ipAllowlists` pgTable — id uuid pk default gen_random_uuid(), orgId uuid notNull references orgs onDelete cascade, cidrBlock varchar(64) notNull, description varchar(255) nullable, createdAt timestamp tz defaultNow notNull. Unique `(orgId, cidrBlock)`, index on org_id. Relations one→orgs. Type exports `IpAllowlist`, `NewIpAllowlist`.

Steps:

1. Append table block to `packages/db/src/schema.ts`
2. `bun run --filter=@devorbyx/db db:generate`
3. `bun run --filter=@devorbyx/db db:migrate` (needs Postgres via `bun run infra:up`)
4. Commit `feat(db): add ip_allowlists table for org network restrictions` (surgical staging: schema.ts hunk + new migration SQL + _journal.json entry)

### Task 2: CIDR utilities (TDD)

**Files:**

- Create: `apps/web/src/lib/network-utils.ts`
- Test: `apps/web/tests/network-utils.test.ts`
- Dep: `ipaddr.js` added to apps/web

Exports: `isValidCidr(cidr): boolean`, `ipMatchesCidr(ip, cidr): boolean`, `isIpInAllowlist(ip, cidrs): boolean`, `extractDashboardSlug(pathname): string | null`, `extractApiOrgId(pathname): string | null`. Cross-family matching bridges IPv4-mapped IPv6 (`::ffff:a.b.c.d` ↔ `a.b.c.d`) by normalizing mapped addrs to IPv4 before compare.

Test matrix: spec's exact case (allowlist `["192.168.1.0/24","10.0.0.5/32"]`: 192.168.1.50→true, 10.0.0.5→true, 192.168.2.50→false) + IPv6 + v4-mapped + malformed-safe + path extraction.

Steps: write test → run FAIL → implement → run PASS → `bun add ipaddr.js` in apps/web first if needed → commit `feat(web): add CIDR matching network utils`.

### Task 3: Allowlist cache + self-lockout guard (TDD)

**Files:**

- Create: `apps/web/src/lib/ip-allowlist.ts`
- Test: `apps/web/tests/ip-allowlist.test.ts`

Exports: `orgIpAllowlistCacheKey(orgId)` = `org:{orgId}:ips`; `orgIdBySlugCacheKey(slug)` = `org-slug:{slug}:id`; `isValidUuid`; `getOrgIdBySlug(slug)` (cache-first, TTL 300); `getCachedIpAllowlist(orgId)` (cache-first, TTL 300, db fallback); `invalidateOrgIpAllowlistCache(orgId)` (blocking invalidate); `selfLockoutError(existingRuleCount, clientIp, newCidr)` → error string or null (only guards count===0 && IP outside).

Tests cover cache key formats, lockout truth table, cache round-trip via existing `setCacheRedisClientForTesting` Map-backed stub.

Commit `feat(web): add org IP allowlist cache and self-lockout guard`.

### Task 4: Management API

**Files:**

- Create: `apps/web/src/app/api/orgs/[orgId]/security/ips/route.ts` (GET, POST)
- Create: `apps/web/src/app/api/orgs/[orgId]/security/ips/[ruleId]/route.ts` (DELETE)

Conventions from `webhooks/route.ts`: `withRole("owner", ...)` from `@/lib/api-middlewares`, zod safeParse → 400 `{error:"Validation failed", details}`, `logAuditAction`, catch-all 500 `{error}`.

POST flow: parse body `{cidrBlock, description?}` → enterprise gate (`org.plan !== "enterprise"` → 403 "Forbidden: Enterprise plan required") → `isValidCidr` → count existing rules → `selfLockoutError(count, extractClientIp(req), cidrBlock)` → 400 if locked out → insert returning → audit → invalidate cache → 201 `{ip: rule}`. Duplicate CIDR → unique constraint → 409.

GET: list rows ordered createdAt desc. DELETE `[ruleId]`: delete where id+orgId → 404 if none → audit → invalidate → `{success:true}`.

Commit `feat(api): add org IP allowlist management endpoints`.

### Task 5: Security settings UI

**Files:**

- Create: `apps/web/src/app/dashboard/[slug]/settings/security/page.tsx` (server component)
- Create: `apps/web/src/app/dashboard/[slug]/settings/security/ip-allowlist-manager.tsx` (client)
- Modify: `apps/web/src/app/dashboard/[slug]/settings/page.tsx` (nav card)

Page follows audit-logs skeleton (getServerSession → org by slug → membership lookup → gates) plus: role must be `owner` else redirect settings; `org.plan !== "enterprise"` → locked-state Card linking billing; else query rules server-side and render `<IpAllowlistManager orgId initialRules>` (createdAt serialized to ISO string).

Manager: webhooks-list conventions — useState list, controlled form (CIDR + description), fetch POST (server error text surfaces verbatim incl. lockout message via toastManager destructive), optimistic prepend/delete with restore-on-fail, empty state explains first-rule IP requirement.

Commit `feat(web): add security settings page for org IP allowlists`.

### Task 6: Proxy enforcement

**Files:**

- Modify: `apps/web/src/proxy.ts`
- Create: `apps/web/src/app/network-denied/page.tsx` (static card)

Add `isNetworkDenied(req: NextRequest): Promise<boolean>` to `ip-allowlist.ts`: extract orgId direct (api path) or via slug lookup (dashboard path); invalid/missing → false (non-tenant unaffected); `getCachedIpAllowlist` catch → fail-open false; empty list → false; deny when client IP matches none.

Proxy insertion between maintenance check and auth redirect, mirroring 429 dual-response pattern: API/JSON → `NextResponse.json({error: "Forbidden: Network access denied for this organization"}, {status:403})`; pages → rewrite `/network-denied` status 403.

Commit `feat(proxy): enforce org IP allowlists on tenant routes`.

### Task 7: Verify + push

Full `turbo run test`, lint, typecheck; fix regressions introduced. Self-review diff for scope creep/debug leftovers. Push current branch (`feat/epic-8-analytics-observability`).

## Known ceilings (deliberate)

- Fail-open enforcement on infra failure
- `extractClientIp` trusts first XFF hop (inherited repo-wide behavior)
- Slug→orgId cache not invalidated on rename (renames don't exist); 300s TTL bounds staleness
- Delete-last-covering-rule self-lockout unguarded (spec scopes guard to first save)

## Spec coverage

Table ✓ migration ✓ owner UI CRUD ✓ enterprise gate ✓ first-rule lockout ✓ `org:{orgId}:ips` cache ✓ proxy 403 tenant routes ✓ non-tenant unaffected ✓ IPv4+IPv6 ✓ spoofing note ✓ spec CIDR test matrix ✓.
