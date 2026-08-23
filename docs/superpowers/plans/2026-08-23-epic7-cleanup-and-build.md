# Epic 7: Cleanup + Build Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Apply EPIC-7-AUDIT.md Part 1 cleanup findings (with 4 investigate-first exceptions), then build Epic 7 (Tasks 67–101: plan generation → gates → sandbox → agent loop → PR) with live verification per stage.

**Architecture:** Python Temporal workflows/activities/services in `apps/api`, thin Next.js API routes + UI in `apps/web` using `[orgId]/[repoId]` params, Drizzle schema already present. Sandbox = Docker (default) / E2B behind one provider interface; GitHub operations host-side via existing Octokit installation client through X-Internal-Secret internal routes; sandbox needs LLM-API egress only.

**Tech Stack:** Temporalio (Python), FastAPI, Next.js 16, Drizzle+postgres.js, Redis pub/sub, LiteLLM proxy, pytest/bun-test/turbo.

**Spec:** EPIC-7-AUDIT.md (Part 1 findings 1–20, Part 2 tasks 67–101), task/Task.md:160–230.

## Global Constraints

- Dev LLM key available via LiteLLM proxy — full live verification required per stage ("looks right" ≠ proof).
- Gates A & B are pure deterministic functions — NO LLM calls.
- Gate B reads actual `git diff` from sandbox, never re-checks the plan.
- Teardown on ALL terminal paths: completed, cancelled, auto_rejected, test_failed, paused_rogue_agent_rollback, timeout, budget-pause-kill.
- Route params: `[orgId]/[repoId]` convention, not Task.md's slug wording.
- Repo-level guardrails feature distinct from org-level Custom Guardrails (`api/orgs/[orgId]/guardrails/`) — do not merge or extend wrong one.
- Reuse: notifications pipeline (createNotification / internal route / send_in_app_notification_activity), Octokit installation client (apps/web/src/lib/github.ts:93), validations pattern (lib/validations/repo.ts), Zod schemas in lib/validations/.
- Do NOT touch task/Task.md checkboxes.
- Commit after every verified checkpoint/stage.
- helloWorldWorkflow stub is scaffolding — build Run workflow in Python.
- Finding #13 six tables kept (Epic 7 queries them). Finding #19 embedder backoff left as-is (audit: "or leave").

---

## PART A — Cleanup

### Checkpoint A1 — Investigate finding #6 (scanner/redactor vs litellm_hooks)

Compare detector coverage:

- [ ] Read apps/api/app/security/scanner.py + app/services/redactor.py vs infra/litellm_hooks.py SecretRedactionHook inline detection
- [ ] Build detector matrix (AWS keys, GitHub tokens, JWTs, PEM private keys, Stripe, generic passwords, emails, phones, SSNs, entropy-based, UUID/hash false-positive handling)
- [ ] Decide case: hook equivalent/better → delete both files; scanner broader → port/have-hook-call-scanner then delete redundant remainder
- Record evidence for CLEANUP-REPORT.

### Checkpoint A2 — Direct applies (findings 1,2,3,4,5,8,10,11,12,14,15,16,17,18,20)

- [ ] #1 delete apps/api/src/ dead tree (~336 lines); fix parity tests' imports; drop "src" from pyproject wheel packages + ruff isort known-first-party
- [ ] #2 delete app/ai/context_assembler.py twin + own test; drop tiktoken dep (verify services copy unused first)
- [ ] #3 swap custom toast → sonner; delete toast.tsx system + anchored-toast manager
- [ ] #4 delete packages/contracts/ package + workspace ref
- [ ] #5 merge twin invite dialogs into one parameterized component
- [ ] #8 empty **init**.py barrels (127-line mega-barrel + 8)
- [ ] #10 consolidate Doppler/Vault duplication on Vault-first runtime path
- [ ] #11 shrink extractOrgId to params-only
- [ ] #12 fix 2-line consumer import site, delete doc_parser/chunker/embedder shims
- [ ] #14 trim shared-types index to imported surface
- [ ] #15 delete dead validation exports across 5 files
- [ ] #16 delete infra/temporal/worker.ts; shrink hello-world trio to one verify script
- [ ] #17 keep one formatRelativeTime, re-export other
- [ ] #18 delete dead exports: ease spring/ease constants, secrets getters, InfiniteGridIntegration export, misc wrappers/dead exports
- [ ] #20 remove @temporalio/activity root devDep, PORT_AGENT env vars, configs "." export entry, turbo sync task
- [ ] Run bun install + turbo build/lint/typecheck/test + pytest + ruff

### Checkpoint A14 — Resolve finding #7 (drizzle-zod block)

Research done: block IS drizzle-zod generated (schema.ts:19); imported only by packages/db/tests/db.test.ts; rbac.ts hand-rolls roles with `as OrgRole` cast at :69.

- [ ] Case A: wire userRoleSchema parse into rbac.ts getUserOrgRole boundary (completes Task 33 intent)
- [ ] Keep block + drizzle-zod dep (tests depend on it). Log deviation from audit.

### Checkpoint A15 — Resolve finding #9 (PgBouncer)

Facts verified: compose service :30-58 transaction-mode :6432; asyncpg pools already statement_cache_size=0 (database.py:35, litellm_hooks.py:229); postgres.js clients live in packages/db/src/index.ts (+migrate.ts/tests), web's direct `postgres` dep removable.

- [ ] Add prepare:false to postgres.js client if missing
- [ ] Repoint RUNTIME DATABASE_URLs to :6432 (compose envs, .env.example, doppler templates); migrations/drizzle-kit stay :5432 direct
- [ ] Smoke test against PgBouncer

### Checkpoint A16 — Resolve finding #6 action per A1 evidence

- [ ] Execute chosen resolution; delete truly-redundant surfaces; run security tests.

### Checkpoint A17 — Dependency sweep

- [ ] npm removals (verified zero refs): @radix-ui/react-dialog, @radix-ui/react-dropdown-menu, @radix-ui/react-slot, postgres (web pkg.json), js-yaml + @types/js-yaml, drizzle-kit dup (web devDeps), @temporalio/activity (root). NOT drizzle-zod (A14 deviation).
- [ ] pip: tiktoken (A2)

### Checkpoint A18 — Verification + report

- [ ] Full suite green: turbo build/lint/typecheck/test, pytest, ruff
- [ ] EPIC-7-CLEANUP-REPORT.md with per-finding action + exception resolutions/evidence
- [ ] Commit

---

## PART B — Epic 7 build (stages commit separately)

### Stage 1 — Plan generation & approval (67–71)

Files: new apps/api/app/services/plan_generator.py (generate_work_plan → {summary, steps[], testing_strategy always populated, estimated_total_files, estimated_total_lines}; LLM via issue_triage.py pattern; cost+snapshot logged); new apps/api/app/workflows/run_workflow.py (@workflow.defn RunWorkflow); worker registration extension; web routes POST api/orgs/[orgId]/repos/[repoId]/runs (create run row + start workflow), PATCH .../runs/[runId]/plan/edit (regenerate + append plan_edit_history); lib/temporal.ts startRunWorkflow/signal helpers; lib/validations/run.ts; verify-or-build approve/reject endpoints + runs/[runId] review UI (audit says absent).

Verify: real issue → plan generated live → statuses advance; steering edit regenerates; approve/reject work against real workflow.

### Stage 2 — Guardrail configuration (72–74)

Files: routes GET/POST/PATCH/DELETE no-go-zones (+[zoneId]) + PUT blast-radius under .../repos/[repoId]/settings/, Maintainer+ gated, glob validation (zod refine compile check); lib/validations/guardrails-repo.ts; UI dashboard/[orgId]/repos/[repoId]/settings/guardrails/page.tsx (No-Go Zones + Blast Radius).

Verify: CRUD roundtrip; invalid glob rejected; contributor 403.

### Stage 3 — Gate A (75–78)

Files: new apps/api/app/services/gate_a.py — pure evaluate_gate_a(plan, zones, limits) → violations; fnmatchcase globs; == limit passes, > fails; zero I/O/LLM. Workflow integration post-generation: fail → auto_rejected + persisted violations, never awaiting_approval; approve endpoint state-guarded (409). UI auto-reject display + Regenerate. Tests apps/api/tests/test_gate_a.py: boundary fixtures (at-limit pass, over-limit fail, nested globs src/** matches src/app/x.ts, unrelated paths pass, zero-file plan, overlapping violations both reported).

Verify live: crafted violating plan → auto_rejected; approve returns 409; UI shows violations.

### Stage 4 — Approval wait & signaling (79–81)

Workflow durable wait: @workflow.signal approve/reject set flags; await workflow.wait_condition (no polling timers — verify via temporal CLI history show). Web endpoints send signals via client handle.signal(). approval_requested notification via send_in_app_notification_activity on reaching awaiting_approval.

Verify: temporal history shows signal-driven resume; notification row lands.

### Stage 5 — Sandbox provisioning (82–83)

New apps/api/app/services/sandbox/: base.py protocol (provision(run_id,user_id,spec)→ref; exec(cmd,timeout_s); read/write_file; teardown), docker_provider.py (docker SDK: --cpus/--memory/--pids-limit, internal network + allowlist egress proxy restricted to LLM domains, pinned image, repo bundle injected host-side), e2b_provider.py same interface, factory by SANDBOX_PROVIDER (default docker). Provisioning requires authenticated user identity, records run.sandbox_id + labels.

Verify live: inside sandbox curl https://example.com BLOCKED, LLM endpoint reachable; identity recorded; teardown removes container.

### Stage 6 — Agent execution loop (84–86)

New apps/api/app/services/agent_loop.py (LLM decides tool call → execute → observe, max_steps cap) + tools.py: read_file, write_file, run_command, search_codebase(rg), create_branch, git_commit (Co-authored-by trailer, Epic 6 pattern). Each step: agent_event_logs row + run_snapshots row + redis PUBLISH runs:{runId} progress (publish side only — Epic 8 consumes). Long activity w/ heartbeat. sandbox_id persisted.

Verify: loop edits real file; event rows land; docker-compose redis SUBSCRIBE sees messages.

### Stage 7 — Gate B (87–90) — highest scrutiny

New apps/api/app/services/gate_b.py pure fn reading ACTUAL diff from sandbox: git diff --no-renames --name-only + --shortstat (handles renames, binary "Bin", empty diff). Workflow integration post-execution → violation path Rogue Agent Rollback: delete remote branch (Octokit via internal route, verify gone via API), close PR if opened, sandbox teardown (verify stopped), status paused_rogue_agent_rollback, maintainer notification. Tests test_gate_b.py: renamed files, binary files, empty diff, zone hit in actual-diff-not-plan scenario.

Verify live: plan-conformant-but-diff-violating change independently caught though Gate A passed; rollback leaves branch gone + PR closed + container gone.

### Stage 8 — Budget, timeout & cancellation (91–94)

Workflow catches BudgetLimitExceededException (Epic 6 pre-hook) mid-activity → persist step/branch state → paused_budget_exceeded → wait_condition resumable pause. /resume-budget sends resume_budget signal — continues from saved step (token spend monotonic, no restart re-spend). Per-command exec timeout kills process + tears down sandbox. /cancel → handle.cancel() → CancelledError handler → teardown → cancelled.

Verify: forced budget cap pauses mid-run (open wait in history); resume continues; hanging sleep-infinity killed + container gone; cancel mid-run terminal clean.

### Stage 9 — Testing guardrail (95–98)

PUT .../settings/testing route + UI fields (Maintainer+, repos columns exist); runner activity: sandbox exec test_command/lint_command, 600s timeout each, output captured → events + publish; nonzero → test_failed. Run-detail testing section + Retry action (retry_tests signal).

Verify: failing cmd ends test_failed with real output; hanging cmd killed at timeout (shortened override); Retry works.

### Stage 10 — PR creation & teardown, assembly (99–101)

Internal route api/internal/repos/[repoId]/create-pr (X-Internal-Secret) wrapping installation Octokit: push commits host-side (git data API) + pulls.create with AI summary/plan/dashboard link/test results. Activity builds commits from sandbox diff, Co-authored-by trailer every commit, persists pr_url/pr_number. Teardown idempotent, wired on every terminal branch + finally.

Teardown matrix individually proven: completed, cancelled, auto_rejected, test_failed, paused_rogue_agent_rollback, timeout, budget-pause-kill — zero orphan containers each time.

Full assembly: happy path end-to-end (issue→plan→GateA→approve→sandbox→execute→GateB→tests→PR→teardown→completed, statuses in order); then each alternate path triggered individually.

---

## Deliverables

- EPIC-7-CLEANUP-REPORT.md (after Part A)
- EPIC-7-BUILD-REPORT.md (per stage: built + scenarios actually triggered + suite status)
- Task.md untouched until human review.
