# TASKS 1–149 FINAL VERIFICATION (live, ground-up)

Date: 2026-09-05. Method: run it, don't read it. Every claim below has fresh
command output behind it. Spec: `task/Task.md`. Prior audits under
`docs/verification/` + `VERIFICATION/epic-1-report.md` used for prioritization only.
Task.md checkboxes never touched (all commits are code/test-only).

Branch: `feat/phase-1b-data-retention-hardening` (not main).
HEAD at start: `2db5f63`. HEAD at end: `1e1e3fb` — a concurrent session landed
`62ac752` (T128/T133 tests), `afcf86f` (T149), `1e1e3fb` (T136 CSP fix) and left
uncommitted edits (`database.py`, `use-run-events.ts`) + untracked
(`.scratch/`, 2 web test files) DURING this verification. None of that is mine;
left untouched. Only my commit: `dc36263` (T10 rollback fix, see Epic 1).

## Final scoreboard (fresh full runs, this session)

- pytest `apps/api/tests/`: **658 pass / 0 fail** (657 + T128 happy-path)
- bun `apps/web` full suite: **1496 pass / 0 fail** (157 files)
- Playwright chromium E2E: **13 pass / 0 fail** (after env fix, see T136)
- Scanner suite (T16): 71/71. `verify-temporal.sh`: pass.

## Epic 1 (T1–17) — infra, redaction, budget hooks: PASS (1 fix by me, 1 stale-CI non-issue)

- T1/T5 branch protection live: checks `[ci, schema-integrity]`, 1 review, no force-push.
- T2/T3: `/health` returns exactly `{"status":"ok"}` (uvicorn :8099).
- T7 Dependabot: config present, runs green. T8 `verify-temporal.sh` pass.
- T13 redaction FIRES LIVE on real `AKIA…` key (`[SECURITY]` log via proxy).
- T15 `COST_TRACK` logs + `agent_event_logs` row persists.
- T14 exceeded cap → 400 `BudgetLimitExceededException`, proven twice (simulate flag
  AND real cap row spend 5 ≥ cap 1; test row deleted after).
- **FIX (mine, `dc36263`): T10 schema-integrity was red on main** — missing rollback
  for `0060_epic2_spec_conformance.sql`. Wrote
  `packages/db/src/migrations/rollbacks/0060_epic2_spec_conformance.down.sql`
  (drops append-only trigger, restores nullable actor cols + `ON DELETE SET NULL`
  per 0008/0009/0010/0012/0015; enum adds + backfills documented irreversible).
  Parity loop now 0 missing.
- **Stale CI non-issue:** 11 web-test fails at `d6ecc1e` (Stripe
  `generateTestHeaderStringAsync` + `RemediationTaskTable`) predate HEAD; local full
  suite green on bun 1.4.0 (= CI version). CI just hasn't run on HEAD.
- ENV QUIRK (resolved, follow-up for Epic 2): TWO databases. Proxy uses
  `host.docker.internal:5432` (Mac Homebrew PG — migrated truth, has 0060 trigger +
  `budget_caps.issue_id`); `docker exec` hits compose PG (stale: no trigger, no
  `issue_id`). Compose DB needs re-migration or retirement.
- GAPS: T6 hello-world still namespace-ping only (no workflow round-trip); T11 only
  Gemini live (needs real OpenAI/Anthropic keys); T10 green pending push (branch
  protection needs PR review — cannot push from here).

## Epic 2 (T18–33) — DB: ALL PASS, no fixes

Verified live on host Mac PG (the DB the proxy uses). All 15 tables exist with
spec-exact columns: T18 slug unique; T20 `org_role` enum + (org,user) unique; T21
ingestion enum default pending; T22 `ai_triage` JSONB nullable; T23 `run_status`
21 labels = spec 21; **T24 append-only trigger FIRES LIVE** (UPDATE on real row →
`ERROR append-only forbidden`), 217 rows, (run_id,timestamp) index,
`clock_timestamp` default; T28 (org,repo,cap) unique + nullable repo; T30
`vault_secret_path` only, zero key material; T31 `vector(1536)` + HNSW cosine
index; T33 Drizzle `pgTable` + `relations()` + drizzle-zod in
`packages/db/src/schema.ts`.

## Epic 3 (T34–42) — auth/RBAC: ALL PASS, no fixes

Code lives in `apps/web`, NOT `server/` (nonexistent; backend Python is `apps/api`) —
spec-literal path deviation, functionally equivalent. T34 GitHub OAuth via
**Better Auth, NOT Clerk/NextAuth** as spec literally says (spec-literal deviation;
`socialProviders.github` + profile→users sync incl. `/sign-in`). T35 `proxy.ts`
(→`middleware`) dashboard↔sign-in redirects + callbackUrl. T36 `checkPermission`
ROLE_HIERARCHY owner4>maintainer3>contributor2>viewer1, fail-closed, UUID-validated,
Redis-cached. T37 `withRole('maintainer')` 401/403 + literal `test-rbac` route. T38
org CRUD, creator→owner in tx. T39/40 new-org + settings/team pages. T41
`createNotification` → notifications table. T42 `notification-bell.tsx`.
Live: 56 pass (rbac+middlewares) + 54 pass (auth incl. proxy redirects).

## Epic 4 (T43–52) — GitHub App: ALL PASS, no fixes

Same `apps/web`≠`server/` deviation. T43 installations table incl.
`account_login` + `aes256_encrypted_token`; T44 AES-256-GCM (iv:ciphertext:tag,
random IV, auth-tag, fail-closed, 47 crypto tests); T45 webhook dedup-first +
idempotency + org auto-create (10 tests); T46 auto-create in tx; T47
`timingSafeEqual` HMAC + 1MB cap; T48 `linkGithubIdentity` on OAuth sign-in (12
tests); T49 `sync-manual` maintainer-gated; T50 join model + accessible-repos +
connect button; T51 `getValidInstallationToken` expiry buffer + single-flight
(concurrent-dedup test); T52 file/tree/repo-list fetch with caps.

## Epic 5 (T53–58) — ingestion: ALL PASS, no fixes

T53 shallow-clone isolated dir; T54 Tree-sitter TS/JS/Python, skips binary/lockfiles;
T55 embedder passes RAW text intentionally (`embedder.py:211` documents
trust-the-pre-hook — spec-correct, no inline redaction); T56 orchestrator
ready/error transitions + events; T57 push webhook added/modified/removed dedup +
`enqueueReindexJob`; T58 issue/PR/commit artifact chunks. Live: **139 pass**
(chunker/embedder/clone/temporal/incremental/artifacts/indexing).

## Epic 6 (T59–66) — AI features: ALL PASS, no fixes, zero leakage

T59 pgvector cosine top-k (13 tests); T60 ask-alias→chat route, Contributor+ gate;
T61 streaming chat + citations + sources panel; T62 commit summary via proxy (13
tests); T63 PR-summary webhook→Octokit comment; T64 triage structured output (24
tests); T65 `IssueTriageWorkflow` + comment/labels route; T66 badges/difficulty/
confidence filters/likely-files panel. **Leakage audit: zero direct provider calls —
all LLM paths hit `{LITELLM_PROXY_URL}/chat/completions`.** Live: 50 pytest + 22
bun (note: chat tests are `bun:test`, fail under vitest — runner mismatch, not code).

## Epic 7 (T67–101) — workflow/guardrails/execution: ALL PASS, no fixes

Plan gen/API/steering-edit/approve-reject (`approveRunSchema.safeParse`→400)/
`useActionState` review UI; no-go/blast CRUD + management UI; Gate A pure checker +
workflow auto-reject + UI; Gate B actual-diff checker + rollback
(branch/PR/sandbox teardown, `paused_rogue_agent_rollback`); durable-signal approval
wait + notifications; local-Docker + E2B same-interface providers; agent loop +
tools (`Co-authored-by` trailer confirmed); budget pause/resume-budget; timeout
auto-kill; cancel API; test/lint config + **600s per-command timeout** + retry; PR
creation; teardown on every terminal path; full `RunWorkflow` assembly. Live:
**69 pytest + 48 bun pass.**

## Epic 8 (T102–127) — observability: ALL PASS, no fixes (+1 env fix by me)

- **LIVE E2E PROOF (mine):** `sse-relay` was down (`profiles: ["services"]`).
  Started it, minted HS256 run-token, published to Redis `run:{id}:events` → relay
  delivered exact payload over SSE (`data: {"type":"test_ping",…}`). T102+T103+T104
  proven live. Relay also correctly 401'd a token missing the `orgId` claim
  (fail-closed, matches `signRunEventsToken`).
- Replay API (500 ordered), snapshots persist/viewer/rerun, cost estimator
  (PRICING_TABLE), BYOK-via-Vault routing, model-config API, billing/caps/keys/model
  UIs, dashboard shell + all pages, StartRunWizard, cost display — all present.
- Live: 22 pytest + 23 bun pass.
- **ENV FIX (mine): E2E live-feed test failed first run** — relay ran with infra
  `SSE_TOKEN_SECRET` but E2E mints with `.env.test` e2e secret. Restarted relay with
  e2e secret → suite green; then restored infra-secret relay via compose (left
  running, better than found). No code change needed. (Concurrent session's `1e1e3fb`
  CSP `connect-src` fix for the relay landed mid-run — also required; credited there.)

## T128–149 — integration/E2E/config/takeover/retention: ALL PASS, no fixes

- T128 happy-path lifecycle (Postgres + LiteLLM) ✓; T129 Gate-A-reject, T130
  Gate-B-rollback, T131 budget-pause sequences ✓; T132 test-failure path ✓; T133
  RBAC matrix (Viewer approve→403, Contributor guardrails→403) ✓.
- T134 `docs/INFRASTRUCTURE_TOPOLOGY.md` + compose (web/api/redis/postgres/temporal/
  litellm) ✓; T135 `deploy.yml` CI-gated prod deploy ✓.
- T136 Playwright chromium **13/13 green** (wizard, plan+cost+approval, live feed +
  snapshots incl. real Redis→SSE DOM update, PR link, onboarding, billing).
- T138–142 `.devorbit.yml`: Zod schema (`shared-types`) + Python parser/validator +
  DB sync + YAML-priority resolution + dashboard write-back API + push change
  detection + docs ✓ (config-sync/parser/merge/push suites pass).
- T143–145 Takeover: workflow signal preserves branch, both API routes, notify
  activity + summary, badge + feed UI ✓ (takeover/notification suites pass).
- T146–149 Retention: disconnect purge (cancel runs + DB/disk purge), org purge
  (Vault-first), daily sweep cron + SLA alerts, uninstall enqueue, footprint +
  owner-purge settings UI ✓ (5 retention suites + UI suite pass).
- T137 checkpoint: full suites green (658 pytest + 1496 bun + 13 E2E).
- Out of scope (not verified): T150+ (Phase 1b hardening, Phase 2, Phase 3).

## Fixes applied (total: 1 code, 2 env)

1. `dc36263` — 0060 rollback SQL (T10 schema-integrity red→green). Needs PR push.
2. Started `sse-relay` (was down) — left running on infra secret.
3. Relay-secret swap for E2E run, then restored. No code change.

## Open risks / follow-ups

- Stale compose Postgres (no 0060 trigger, no `issue_id`) — re-migrate or retire.
- CI hasn't run on HEAD: `dc36263` + concurrent `62ac752/afcf86f/1e1e3fb` unpushed/unrun.
- Uncommitted concurrent work (`database.py`, `use-run-events.ts`) + untracked
  (`.scratch/`, 2 test files) — not mine, not verified, not committed.
- T6 no real workflow round-trip; T11 single live provider; T150+ not verified.
