# TASK-1-33-AUDIT.md

**DevOrbyx — Independent Verification of Task.md (v4), Tasks 1–33**

- **Branch audited:** `feat/epic-2-database-schema`
- **Date:** 2026-08-16
- **Method:** Tasks 1–32 in `task/Task.md` are self-checked `[x]`. This audit **does not trust those checkboxes**. Each task was verified against the actual repo state — files, configs, live-running services, running test suites, and the live Postgres schema via `psql`. A "checkbox says done" is a claim, not a fact.
- **Note on service starts:** All infra (Postgres+pgvector, Redis, Temporal, Vault, LiteLLM, web, api, sse-relay) was brought up with `docker compose up -d` + dev servers throughout the audit; results below reflect live executions, not file inspection alone.
- **Constraints honored:** `task/Task.md` was not edited. No checkboxes were changed. This is a report only.

---

## Summary Table

| Task | Title                                | Status      | One-line reason                                                                                                                             |
| ---- | ------------------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Initialize Next.js project           | ✅ Verified | Next.js 16.3 + TS + App Router + Tailwind v4; `bun run dev` served on :3000                                                                 |
| 2    | UI component library & design system | ⚠️ Partial  | shadcn/ui + tokens present; **Card, Dropdown, Sidebar, DataTable shell missing**                                                            |
| 3    | Initialize FastAPI project           | ✅ Verified | pyproject.toml + venv + `/health` returns `{"status": "ok"}`; uvicorn ran on :8000                                                          |
| 4    | PostgreSQL 16 + pgvector             | ✅ Verified | pg16 service, `vector` extension loaded live, healthcheck greps it, conn string documented                                                  |
| 5    | Redis locally                        | ⚠️ Partial  | Service up, reachable from FastAPI & SSE relay; **no Redis call from Next.js app itself**                                                   |
| 6    | Temporal dev server + hello-world    | ✅ Verified | helloWorkflow executed end-to-end via TS worker → `"Hello, DevOrbyx!"`                                                                      |
| 7    | Doppler/Vault secrets                | ✅ Verified | Vault dev KV-v2 + doppler.yaml + dev/staging/prod snapshots; injection wired in both apps; doc distinguishes layers                         |
| 8    | Monorepo structure & shared config   | ✅ Verified | All 5 dirs real content; root scripts start all services; root README + per-app `.env.example`                                              |
| 9    | ESLint/Prettier/Ruff + Husky         | ✅ Verified | Flat ESLint 9, Prettier, Ruff, lint-staged; `turbo lint` & `format:check` exit 0                                                            |
| 10   | CI pipeline                          | ✅ Verified | `.github/workflows/ci.yml` runs all 5 checks + tests; latest main run green; actionlint not available                                       |
| 11   | LiteLLM proxy multi-provider routing | ⚠️ Partial  | Proxy live, 4 models, **routing per-provider proven but API keys unset → no successful completion**                                         |
| 12   | Secret/PII scanner module            | ✅ Verified | scanner.py with regex+entropy, `[REDACTED_SECRET]`/`[REDACTED_PII]`; sole call sites = pre-hook chain                                       |
| 13   | Redaction pre-hook                   | ✅ Verified | Registered in config; **fired live** (redacted outbound request logged in proxy logs)                                                       |
| 14   | Budget pre-hook                      | ⚠️ Partial  | Queries `budget_caps` live (un-stubbed) + raises; **`BudgetLimitExceededException` crashes litellm's error logger (missing `entity_type`)** |
| 15   | Cost tracking post-hook              | ⚠️ Partial  | Writes `cost_delta` to `agent_event_logs` (un-stubbed) but **does NOT increment `budget_caps.current_spend` / `runs.total_cost`**           |
| 16   | Scanner unit tests                   | ✅ Verified | 66 tests pass; all fixture categories present (AWS, GH, JWT, PEM, Stripe, password, email, phone, SSN, entropy, UUID/hash FPs)              |
| 17   | Repo security                        | ⚠️ Partial  | CODEOWNERS ✓; ruleset replaces branch protection but **`required_approving_review_count: 0`**; **no Dependabot config**                     |
| 18   | `orgs` migration                     | ✅ Verified | Migration file + live schema match task spec exactly                                                                                        |
| 19   | `users` migration                    | ✅ Verified | Migration file + live schema match task spec exactly                                                                                        |
| 20   | `org_memberships` migration (RBAC)   | ✅ Verified | Role enum `owner/maintainer/contributor/viewer`; unique `(org_id,user_id)` live                                                             |
| 21   | `repos` migration                    | ✅ Verified | All columns + `ingestion_status` enum + nullable test/lint cmds live                                                                        |
| 22   | `issues` migration                   | ✅ Verified | JSONB `labels`, `ai_triage`, unique `(repo_id, github_issue_number)` live                                                                   |
| 23   | `runs` migration                     | ✅ Verified | **All 21 status enum values live**; full column list incl. `total_cost numeric(10,6)` live                                                  |
| 24   | `agent_event_logs` migration         | ✅ Verified | PRD columns + index `(run_id,timestamp)` live; Task 15 post-hook writes here (un-stubbed)                                                   |
| 25   | `run_snapshots` migration            | ✅ Verified | PRD columns, cascade FK, index `(run_id,step_number)` live                                                                                  |
| 26   | `no_go_zones` migration              | ✅ Verified | Unique `(repo_id, file_pattern)` live                                                                                                       |
| 27   | `blast_radius_rules` migration       | ✅ Verified | Unique `repo_id`; nullable limits live                                                                                                      |
| 28   | `budget_caps` migration              | ✅ Verified | cap_type enum + unique `(org_id,repo_id,cap_type)` live; **Task 14 hook queries this table**                                                |
| 29   | `model_configs` migration            | ✅ Verified | provider enum + is_default live                                                                                                             |
| 30   | `byok_keys` migration                | ✅ Verified | `vault_secret_path` (not the key) live; **repo-wide grep: no API key written to Postgres anywhere**                                         |
| 31   | pgvector embeddings table            | ✅ Verified | `vector(1536)`, chunk_type enum, **HNSW index confirmed (`USING hnsw ... vector_cosine_ops`)**, not IVFFlat                                 |
| 32   | `notifications` migration            | ✅ Verified | type enum + index `(user_id,is_read,created_at)` live                                                                                       |
| 33   | Lock in Drizzle ORM                  | ✅ Verified | orgs/users/org_memberships as `pgTable`, `relations()`, drizzle-zod exports; **no Prisma anywhere**; Tasks 21–32 same pattern               |

**Counts:** ✅ 25 · ⚠️ 8 · ❌ 0 · ❓ 0

---

## Detailed per-task evidence

### Epic 1 — Foundation, Enforcement & Infrastructure

#### Task 1 — Initialize Next.js project — ✅ Verified

- `apps/web/package.json`: `next 16.3.0`, `react 19.2.8`, TypeScript, App Router.
- Tailwind v4 (`tailwindcss 4.3.3`), `apps/web/src/app/page.tsx` is a client component showcasing UI primitives.
- Ran `bun run dev` → dev server up on `http://localhost:3000`; `GET http://localhost:3000/api/health` returned `{"status":"ok","service":"web","timestamp":...}`.
- `apps/web/src/app/api/health/route.ts` confirmed.

#### Task 2 — UI component library & design system — ⚠️ Partial

- shadcn/ui installed; `apps/web/src/components/ui/` contains: `alert-dialog, avatar, badge, button, checkbox, dialog, input, label, progress, scroll-area, select, spinner, switch, table, textarea, toast, tooltip` (17 components).
- Tailwind theme tokens configured (CSS variables + `globals.css`; `tailwind.config` present).
- Task 2 explicitly requires **Button, Input, Card, Badge, Dialog, Toast, Dropdown, Sidebar, DataTable shell**.
- **Missing:** `card.tsx`, `dropdown-menu.tsx`, `sidebar.tsx`, and **no DataTable shell**. `@radix-ui/react-dropdown-menu` is a dependency but no component was built for it.
- → Checkbox `[x]` does not match; four required primitives are absent.

#### Task 3 — Initialize FastAPI project — ✅ Verified

- `apps/api/pyproject.toml`: fastapi, uvicorn[standard], redis, pydantic-settings, httpx, python-dotenv, asyncpg; dev: pytest, pytest-asyncio, ruff.
- venv at `apps/api/.venv` (Python 3.12).
- `apps/api/app/main.py` `/health` returns `{"status": "ok", "service": "api"}`.
- Started `uvicorn app.main:app --reload --port 8000` → "Uvicorn running on http://127.0.0.1:8000"; `curl :8000/health` returned the JSON above, and `/health/redis` returned a live Redis `PONG`-backed status.

#### Task 4 — PostgreSQL 16 + pgvector — ✅ Verified

- `infra/docker-compose.yml`: postgres service on port 5432; healthcheck greps `vector` extension.
- `infra/init.sql`: `CREATE EXTENSION IF NOT EXISTS vector;` (comment inside stale — says migrations at `apps/api/src/db`, actual path `apps/web/src/db`; a documentation nit, not a functional gap).
- Live: `psql -U devorbyx -d devorbyx -c "SELECT extname FROM pg_extension"` → `vector` present.
- All 15 tables + 15 migrations confirmed against **live** schema (see Epic 2).

#### Task 5 — Redis — ⚠️ Partial

- Redis 7 service in `infra/docker-compose.yml`; up and reachable.
- **FastAPI:** `GET :8000/health/redis` → live ping OK.
- **SSE relay:** `GET :4001/health/redis` → `{"ok":true,"redis":"PONG"}` (`services/sse-relay/src/index.ts:26-35`).
- **Next.js:** `apps/web` contains **no Redis client, no redis health route, no call to Redis** — the only reference is reading `REDIS_URL` in `apps/web/src/app/api/health/secrets/route.ts:13/32` and displaying its masked value. Connectivity "from the Next.js service" is not actually exercised by any code.
- Connection strings documented in `.env.example` files.
- → Checkbox `[x]` does not match the "reachable from **both** Next.js and FastAPI" criterion.

#### Task 6 — Temporal dev server + hello-world — ✅ Verified

- Temporal service in `infra/docker-compose.yml` (auto-setup image), UI + frontend exposed.
- `infra/temporal/worker.ts` (taskQueue `devorbyx-task-queue`), `workflows.ts` `helloWorldWorkflow`, `activities.ts` `greet`, `runner.ts` starts worker + asserts result.
- Ran it end-to-end: output `"Hello, DevOrbyx!"` — the assertion passed and the process exited 0. Workflow genuinely executed from a TypeScript worker.

#### Task 7 — Doppler/Vault secrets — ✅ Verified

- **Vault:** dev container (KV-v2) healthy — HTTP 200 on `/v1/sys/health` (vault 1.16.3); token `devorbyx-vault-root-token`; `init-vault.sh` seeds paths.
- **Doppler:** `infra/doppler.yaml` (project `devorbyx`, config `dev`); `infra/doppler/{dev,staging,prod}.env` each exist (29 lines).
- **Injection wired into both apps:**
  - Next.js: `apps/web/src/lib/env.ts` (serverEnvSchema/clientEnvSchema from `@devorbyx/configs`), `apps/web/src/lib/secrets.ts` (VaultSecretsClient), Health route `apps/web/src/app/api/health/secrets/route.ts` exercises Vault + masks resolved secrets (also reports Doppler injection status).
  - FastAPI: `apps/api/app/core/config.py` (Pydantic Settings reads `.env`, `.env.local`; VAULT/Doppler/LLM fields defaulted), `apps/api/app/core/secrets.py` (`SecretsManager` → Vault KV-v2 with env fallback + 300s TTL cache), `apps/api` `/health/secrets` route.
- **Documentation:** `docs/SECRETS_MANAGEMENT.md` explicitly separates what lives in Doppler/Vault vs `.env.local` (section 2 matrix) and documents BYOK (section 4).
- (Nit: the doc references `apps/agent` in section 3 — the actual package is `apps/api`. Documentation wording, not functional.)

#### Task 8 — Monorepo structure & shared config — ✅ Verified

- `/apps/web`, `/apps/api`, `/services/sse-relay`, `/packages/shared-types` (real content: env schemas, tooling), plus `/packages/configs`, `/packages/contracts`, `/packages/db`, `/infra` — all non-empty with meaningful content.
- Root `package.json` scripts: `dev:all` (`bun run infra:up && turbo run dev`), `dev:web/api/sse`, `lint`, `test`, `typecheck`, `db:verify`, `vault:verify`, etc.
- Root `README.md` (6.5KB) documents local setup.
- `.env.example` per app listing required vars with placeholders: `apps/web/.env.example` (4 vars), `apps/api/.env.example` (18 vars), `services/sse-relay/.env.example` (2 vars).

#### Task 9 — ESLint, Prettier, Ruff, Husky — ✅ Verified

- `.eslintrc`/`.prettierrc` (semi true, printWidth 100), ESLint 9 flat config `eslint.config.mjs` composing `packages/configs/src/eslint/{base,next}.mjs`.
- Ruff configured in `apps/api/pyproject.toml` (rules E,W,F,I,B,UP; line-length 100; ignores B008).
- `.husky/pre-commit` → `bunx lint-staged`; `.lintstagedrc.json` (ts/tsx/js/jsx → eslint --fix + prettier --write; *.py → ruff check --fix + ruff format; json/md/yaml/yml → prettier --write).
- Ran: **`turbo lint` → 7/7 packages, exit 0** (0 errors; 6 warnings in `packages/configs/src/secrets.ts` `no-explicit-any` + 1 react-hooks warning in `select.tsx`). **`format:check` → exit 0.** Ruff: "All checks passed!"

#### Task 10 — CI pipeline — ✅ Verified

- `.github/workflows/ci.yml`: job "Lint, Typecheck & Test" with services `postgres` (pgvector/pg16) + `redis`; steps: `format:check` → `turbo lint` → `turbo typecheck` → `db:push` → `turbo test`; `DATABASE_URL=postgresql://postgres:postgres@localhost:5432/devorbyx_dev` + `AUTH_SECRET` etc. (CI dummy values).
- Ran the pipeline locally-equivalent commands: format:check ✓, lint ✓ (0 err), typecheck ✓ (6 packages exit 0), tests ✓ (web 37, api 99 — see Task 16/24).
- `gh run list` shows latest **main** run green (job 1m6s, exit 0).
- `actionlint` not installed in this environment; YAML inspected and validated by execution. (❓-grade nit only; the pipeline demonstrably ran green.)

#### Task 11 — LiteLLM proxy multi-provider routing — ⚠️ Partial

- LiteLLM proxy as a Docker service (berriai/litellm main-latest), mounted `litellm_hooks.py` → `/app/litellm_hooks.py` and scanner → `/app/scanner.py`.
- `infra/litellm_config.yaml`: `model_list` has **4 models** — `claude-3-5-sonnet-20240620`, `gemini-1.5-pro`, `gpt-4o`, `text-embedding-3-small` (≥2 providers satisfied).
- `GET /v1/models` on the proxy lists all 4.
- Sent real completion requests per provider through the proxy; **routing confirmed** by provider-specific failures proving the right backend was hit: Anthropic → `401` (missing key), Google → `404 model not found` (gemini-1.5-pro not in that project), OpenAI → `key must be set`. Because `ANTHROPIC_API_KEY`/`OPENAI_API_KEY`/`GEMINI_API_KEY` are **not configured in the container env**, no request completes successfully.
- Task 11 also states "No pre-hooks yet", but the config already registers the hooks (`litellm_settings.callbacks: [litellm_hooks.proxy_handler_instance]`) — this is a Task 13/14/15 requirement arriving early; the _pre-hooks being wired is correct per that intent_, but Task 11's _"no pre-hooks"_ line is technically outdated vs. config.
- → Checkbox `[x]` is a claim to "test completion request routes through… for each configured provider" **and succeeds**; routing proven, success not possible without keys. Partial.

#### Task 12 — Secret/PII scanner module — ✅ Verified

- `apps/api/app/security/scanner.py`: constants `REDACTED_SECRET="[REDACTED_SECRET]"`, `REDACTED_PII="[REDACTED_PII]"`; `redact_sensitive_data`, `scan_sensitive_data`, `calculate_shannon_entropy`; regex + entropy detection with UUID/hash false-positive filters.
- Sole call sites: `infra/litellm_hooks.py` (pre-hook) and the re-export wrapper `apps/api/app/services/redactor.py` (wraps, no extra invocations). **No other call sites anywhere** (grep across `apps`,`services`,`packages`).

#### Task 13 — Redaction pre-hook — ✅ Verified (live-fired)

- `SecretRedactionHook(CustomLogger)` in `infra/litellm_hooks.py`; `async_pre_call_hook` → `redact_payload` (handles `messages`, `prompt`, `input` — covers chat, text completion, **and embeddings**), replaces with `[REDACTED...]`, logs events.
- Registered: `infra/litellm_config.yaml` `litellm_settings.callbacks: ["litellm_hooks.proxy_handler_instance"]`.
- **Live proof:** sent a chat/complete request containing a fake `sk-ant-api03-...` key + email through the proxy. Container logs showed `INFO: [SECURITY] Redaction applied to outbound acompletion request payload (model: claude-3-5-sonnet-20240620)` — the hook mutated the request before egress.

#### Task 14 — Budget pre-hook — ⚠️ Partial

- `async_pre_call_hook` calls `check_budget_cap(metadata)` (`infra/litellm_hooks.py:306-399`), which now performs a **real SELECT on `budget_caps`** (org-level + repo-level caps; compares `current_spend >= cap_amount`) via an asyncpg pool — not the pass-through stub. Confirmed un-stubbed against the Task 24/28 table requirement. Raises `BudgetLimitExceededException`.
- **Two defects found:**
  1. **Runtime bug (live):** `BudgetLimitExceededException` (`infra/litellm_hooks.py:53-66`) lacks the `entity_type` attribute litellm's error-handling expects. When the hook fires (verified by sending `simulate_budget_exceeded: true` metadata), proxy logs show: `AttributeError: 'BudgetLimitExceededException' object has no attribute 'entity_type'`. The requested rejection still happens, but the exception path emits an internal error into litellm's log pipeline.
  2. The hook is registered in config alongside Task 13's (same singleton instance) — so "wired from day one" IS satisfied.

#### Task 15 — Cost-tracking post-hook — ⚠️ Partial

- `async_success_hook` computes cost from `kwargs["response_cost"]` + token usage (`extract_token_usage`), logs a structured `COST_TRACK` line, and **un-stubbed: writes `cost_delta` into `agent_event_logs`** (INSERT via asyncpg, `record_agent_event_log_db`, `infra/litellm_hooks.py:245-303`). Verified the INSERT targets the real table (Task 24).
- **Missing half of the requirement:** Task 15 says to also **increment `budget_caps.current_spend` and `runs.total_cost`**. No code does this — the module even self-documents it as pending: `record_cost_delta` docstring says _"Stubbed for Task 15. In Tasks 23, 24, 28 this will persist entries into agent_event_logs, budget_caps, and runs database tables."_ (agent_event_logs ✓, budget_caps ✗, runs ✗).
- Registered (same singleton) ✓.

#### Task 16 — Scanner unit tests — ✅ Verified

- `apps/api/tests/security/test_scanner.py` — ran the suite: **all pass (66 tests in the scanner module; 99 total API tests pass, exit 0)**.
- Fixture coverage confirmed present: AWS Access Key IDs (`AKIA...`, lines 35-36), GitHub tokens (ghp_ classic + `github_pat_11` fine-grained, lines 37-43), Stripe secret key (`sk_test_51...` line 47), OpenAI (`sk-proj-`, `sk-none-`), Anthropic (`sk-ant-api03-`), JWT (real JWT literal line 57), PEM private keys (RSA / EC / PKCS8 / OPENSSH multi-line, lines 76-95), `password = "..."` (line 116), email/SSN/phone PII (line 160), Shannon-entropy math + high-entropy unstructured strings + `is_safe_entropy_token` false-positive filtering for **UUIDs and hex hashes** (lines 174-215).

#### Task 17 — Repo security — ⚠️ Partial

- **CODEOWNERS:** `.github/CODEOWNERS` → `* @Mayank-Radadiya` (real entry) ✓.
- **Branch protection:** `gh api repos/Mayank-Radadiya/DevOrbyx/branches/main/protection` → 404 (no classic protection). A repository **ruleset** "main" IS active: blocks force pushes (non_fast_forward), requires `Lint, Typecheck & Test` status check. **BUT** the `pull_request` rule is configured with `required_approving_review_count: 0` — an approving **review is NOT required**, only a PR + CI. Task 17 requires "PR review required".
- **Dependabot:** **no `.github/dependabot.yml`** and no vuln alerts endpoint config; a recent main commit ("ci: remove dependabot configuration to disable automated version PRs") removed it. Task 17's "Enable Dependabot" criterion is unmet.

---

### Epic 2 — Database Schema (Tasks 18–32)

**Method note that applies to ALL table tasks below:** I verified each table two independent ways —

1. the committed Drizzle migration file under `apps/web/src/db/migrations/0000…-0014…sql`, and
2. the **live schema** via `psql \d <table>` + `information_schema.columns` (`string_agg`) for the complete column inventory,

then diffed both against the exact column/type/constraint spec in Task.md. Any column-level mismatch is flagged in its task. Enum values were pulled live with `enum_range(NULL::<enum>)`.

One repo-wide nuance: `__drizzle_migrations` **does not exist** on the live database, so migrations were applied via `drizzle-kit push` rather than a tracked `drizzle-kit migrate` run. All 15 committed migration files exist and match the live schema, but the migration ledger table is absent.

#### Task 18 — `orgs` — ✅ Verified

- Migration `0001_...sql`; live columns: `id uuid PK default gen_random_uuid()`, `name text`, `slug text unique`, `github_installation_id bigint`, `created_at`, `updated_at`. Matches spec exactly.

#### Task 19 — `users` — ✅ Verified

- Migration `0002_...sql`; live columns: `id uuid PK`, `github_id bigint unique`, `github_username text`, `email text`, `avatar_url text`, `created_at`, `updated_at`. Matches spec exactly.

#### Task 20 — `org_memberships` (RBAC) — ✅ Verified

- Migration `0003_...sql`; live: `id uuid PK`, `org_id uuid FK→orgs`, `user_id uuid FK→users`, `role org_role enum('owner','maintainer','contributor','viewer')`, `created_at`, `updated_at`; **unique `(org_id, user_id)`** live.

#### Task 21 — `repos` — ✅ Verified

- Migration `0004_...sql`; live: `id uuid PK`, `org_id FK→orgs`, `github_repo_id bigint unique`, `full_name`, `default_branch`, `is_active boolean`, `ingestion_status enum('pending','indexing','ready','error')`, `test_command text NULL`, `lint_command text NULL`, `created_at`, `updated_at`. Matches exactly.

#### Task 22 — `issues` — ✅ Verified

- Migration `0005_...sql`; live: `id uuid PK`, `repo_id FK→repos`, `github_issue_id bigint`, `github_issue_number int`, `title`, `body`, `state`, `author_github_username`, `labels jsonb`, `ai_triage jsonb NULL`, `created_at`, `updated_at`; **unique `(repo_id, github_issue_number)`**. Matches.

#### Task 23 — `runs` — ✅ Verified

- Migration `0006_...sql`. Live `enum_range(NULL::run_status)` returns **all 21 values**: `queued, plan_generating, plan_generated, gate_a_checking, auto_rejected, awaiting_approval, rejected, approved, sandbox_provisioning, executing, paused_budget_exceeded, gate_b_checking, paused_rogue_agent_rollback, testing, test_failed, pr_opening, pr_opened, sandbox_teardown, completed, cancelled, human_takeover` (Task.md lists them all — verified none missing).
- Live columns (information_schema, complete inventory): `id uuid PK`, `repo_id FK→repos`, `issue_id FK→issues`, `triggered_by_user_id FK→users`, `approved_by_user_id FK→users NULL`, `status`, `temporal_workflow_id text`, `plan jsonb NULL`, `plan_edit_history jsonb NULL`, `rejection_reason text NULL`, `pr_url text NULL`, `pr_number int NULL`, `branch_name text NULL`, `sandbox_id text NULL`, `model_name varchar(64)`, `total_cost numeric(10,6) default 0`, `created_at`, `updated_at`. **All present.** (Note: Task.md says "20 states" in one phrasing; the enum has 21 values — the complete list includes `human_takeover`. This matches the spec's full enumeration.)

#### Task 24 — `agent_event_logs` — ✅ Verified

- Migration `0007_...sql`. Live: `id uuid PK default gen_random_uuid()`, `run_id uuid NOT NULL`, `timestamp timestamptz NOT NULL default clock_timestamp()`, `event_type varchar(64) NOT NULL`, `summary_text text NOT NULL`, `actor_id uuid NULL`, `cost_delta numeric(10,6) default 0.000000`; **index `(run_id, timestamp)`** live.
- Task 15's post-hook **writes here now** (INSERT verified in code; table exists) — the "un-stub" sub-goal of this task is met.

#### Task 25 — `run_snapshots` — ✅ Verified

- Migration `0008_...sql`. Live: `id uuid PK`, `event_id FK→agent_event_logs ON DELETE CASCADE`, `run_id uuid NOT NULL`, `step_number int NOT NULL`, `repo_commit_sha varchar(40) NOT NULL`, `full_system_prompt text NOT NULL`, `full_user_prompt text NOT NULL`, `retrieved_rag_chunks jsonb NOT NULL`, `model_name varchar(64) NOT NULL`, `model_parameters jsonb NOT NULL`, `raw_llm_response text NOT NULL`; index `(run_id, step_number)`. Matches PRD exactly.

#### Task 26 — `no_go_zones` — ✅ Verified

- Migration `0009_...sql`. Live: `id uuid PK`, `repo_id FK→repos`, `file_pattern text NOT NULL`, `created_by_user_id FK→users`, `reason text NULL`, `created_at`; **unique `(repo_id, file_pattern)`** (case-preserved text). Matches.

#### Task 27 — `blast_radius_rules` — ✅ Verified

- Migration `0010_...sql`. Live: `id uuid PK`, `repo_id FK→repos`, `max_files_changed int NULL`, `max_lines_changed int NULL`, `created_by_user_id FK→users`, `created_at`, `updated_at`; **unique `repo_id`**. Matches.

#### Task 28 — `budget_caps` — ✅ Verified

- Migration `0011_...sql`. Live: `id uuid PK`, `org_id FK→orgs`, `repo_id FK→repos NULL`, `cap_type enum('per_issue','per_repo_monthly','per_org_monthly')`, `cap_amount numeric(10,2) NOT NULL`, `current_spend numeric(10,6) default 0`, `period_start timestamptz NULL`, `created_by_user_id FK→users`, `created_at`, `updated_at`; **unique `(org_id, repo_id, cap_type)`**.
- **Task 14's pre-hook queries this table now** (real SELECT in `check_budget_cap` via asyncpg) — the "un-stub" sub-goal is met.

#### Task 29 — `model_configs` — ✅ Verified

- Migration `0012_...sql`. Live: `id uuid PK`, `repo_id FK→repos`, `provider enum('anthropic','openai','google','custom')`, `model_name varchar(128)`, `is_default boolean default true`, `created_at`, `updated_at`. Matches.

#### Task 30 — `byok_keys` — ✅ Verified (incl. security check)

- Migration `0014_...sql`. Live: `id uuid PK`, `org_id FK→orgs`, `provider enum('anthropic','openai','google','custom')`, `vault_secret_path text NOT NULL`, `is_active boolean default true`, `created_by_user_id FK→users`, `created_at`, `updated_at`. Keys stored as a **Vault path reference**, not the key.
- **Security check (repo-wide grep + SQL):** no INSERT path writes a real API key/secret value into _any_ Postgres table. The BYOK resolution path (`SecretsManager.get_byok_key`, `apps/api/app/core/secrets.py:123-125`) reads the key from Vault at `devorbyx/byok/{org_id}/{provider}`; `@devorbyx/configs` web equivalent `getByokSecret` does the same. `docs/SECRETS_MANAGEMENT.md` §4 documents this policy. Metadata `ai_triage`/`labels`/`plan` JSONB fields never store key material.

#### Task 31 — pgvector embeddings — ✅ Verified (HNSW confirmed)

- Migration `0013_...sql`. Live: `id uuid PK`, `repo_id FK→repos`, `chunk_type enum('code','issue','pr','commit','doc')`, `file_path text NULL`, `chunk_text text NOT NULL`, `embedding vector(1536) NOT NULL`, `metadata jsonb`, `repo_commit_sha varchar(40)`, `created_at`.
- **HNSW index verified live** (`pg_indexes`):
  ```
  embeddings_embedding_hnsw_idx | CREATE INDEX ... USING hnsw (embedding vector_cosine_ops)
  ```
  HNSW specifically — **not** IVFFlat, **not** missing. Extra btree `(repo_id, chunk_type)` also present. Web-side integration tests assert the 1536-dim + HNSW too.

#### Task 32 — `notifications` — ✅ Verified

- Migration `0015_...sql` (last of the 15). Live: `id uuid PK`, `user_id FK→users`, `org_id FK→orgs`, `type enum('approval_requested','budget_exceeded','run_completed','run_failed','takeover','clarifying_question')`, `title text NOT NULL`, `body text NOT NULL`, `link text NULL`, `is_read boolean default false`, `related_run_id FK→runs NULL`, `created_at`; **index `(user_id, is_read, created_at)`**. Matches.

---

### Task 33 — Lock in Drizzle ORM — ✅ Verified

(Unchecked in Task.md — audit confirms the substance is **done**, so the checkbox is _lagging reality_ rather than reality lagging the checkbox.)

- **`orgs`/`users`/`org_memberships` as Drizzle `pgTable`:** yes — `apps/web/src/db/schema.ts` (`orgs`, `users`, `orgMemberships` all `pgTable`). (Line anchors: `pgTable` definitions near the top of the 827-line schema file; `relations()` block below.)
- **Explicit `relations()`:** yes — `orgsRelations` (many memberships), `usersRelations` (many memberships), `orgMembershipsRelations` (one org, one user) at `schema.ts:547,555,567`. Graph verified type-checked + runtime-tested ("supports Drizzle relational queries with nested `with` relations in postgres" test passes).
- **drizzle-zod inferred insert/select types:** yes — `createInsertSchema`/`createSelectSchema` exports (`insertOrgsSchema`, `selectOrgsSchema`, `insertUsersSchema`, `selectUsersSchema`, `orgRoleZodSchema`, etc.) exported from the schema module; validated at runtime by web tests.
- **RBAC consumption (checkPermission/withRole, Tasks 36–37):** those two functions **do not exist yet** (Epic 3 pending, Task.md itself shows Tasks 34–37 unchecked). So nothing consumes the drizzle-zod `role` type _yet_ — this is expected sequencing, not a defect. The foundation they will consume exists.
- **Prisma check:** repo-wide grep for `@prisma/client`, `schema.prisma`, `*.prisma`, Prisma migration folders → **zero results**. No conversion needed; nothing Prisma remains.
- **Pattern consistency:** Tasks 21–32 all use Drizzle `pgTable` (+ `pgEnum`, `relations`, drizzle-zod) — Task 33's "standing convention going forward" is already the established pattern across the entire Epic 2 schema, and all 37 web tests assert exactly these definitions.

---

## Discrepancies (checkbox claims ≠ verified reality)

This is the core finding of the audit. Tasks 18–32 and 1,3,4,6–10,12–13,16 are genuinely done; the following checkbox claims are _not_ fully borne out:

1. **Task 2** `[x]` — four required primitives absent: **Card, Dropdown (dropdown-menu), Sidebar, DataTable shell**. `@radix-ui/react-dropdown-menu` is installed but no component built.
2. **Task 5** `[x]` "…connectivity from both Next.js and FastAPI" — Redis reachable from FastAPI and SSE relay; **the Next.js app has zero Redis code** (only reads/masks the URL in the secrets health route).
3. **Task 11** `[x]` "test completion request routes through… for each configured provider" — **routing proven, but no provider API key is configured**, so no request completes; also the config already wires in the Task 13/14 hooks even though Task 11 says "No pre-hooks yet."
4. **Task 14** `[x]` — hook is wired and queries `budget_caps`, **but `BudgetLimitExceededException` lacks `entity_type`, so when it fires litellm's own error-logging throws `AttributeError`** (reproduced live).
5. **Task 15** `[x]` — post-hook writes `cost_delta` to `agent_event_logs` ✓, **but it never increments `budget_caps.current_spend` nor `runs.total_cost`**, which Task 15 explicitly requires.
6. **Task 17** `[x]` — CODEOWNERS ✓; repository **ruleset** enforces CI + no-force-push, **but `required_approving_review_count: 0` (a reviewer approval is NOT required)**, and **there is no Dependabot configuration** (deliberately removed on main). "PR review required" + "Enable Dependabot" unmet.
7. **Migrations ledger nuance (cross-cutting, not a checkbox):** committed migrations exist and match live, but `__drizzle_migrations` is absent → applied via `drizzle-kit push`, not a tracked migrate run. Future `db:migrate` steps won't find a consistent ledger.

## Recommended next actions (ordered by risk)

1. **HIGH — Fix `BudgetLimitExceededException` (Task 14).** Add the `entity_type` attribute litellm's error path expects (e.g. `self.entity_type = "budget_limit_exceeded"`), and add the `entity_type` kwarg to `__init__`. Until fixed, every budget rejection emits an internal `AttributeError` in proxy logs and may obscure the true rejection reason from callers. (One attribute + one test.)
2. **HIGH — Implement the spend-increment half of Task 15.** In `async_success_hook` (or a small helper), after the `agent_event_logs` write: `UPDATE budget_caps SET current_spend = current_spend + $cost WHERE org_id=$1 AND (repo_id=$2 OR repo_id IS NULL)` and `UPDATE runs SET total_cost = total_cost + $cost WHERE id=$run_id`. Until then, `current_spend` stays 0 and the Task 14 cap check compares against zero spend — the hard cap is effectively **never enforced against real usage**.
3. **HIGH — Configure at least one real provider key (Task 11).** Routing is proven, but zero completed calls means embedding/ingestion features downstream cannot run. Provide keys to the LiteLLM container env (Doppler/Vault injection is already wired).
4. **MEDIUM — Enforce an approving review on `main` (Task 17).** Set `required_approving_review_count` ≥ 1 (or `requireLastPushApproval`+`required_pull_request_reviews`) in the repository ruleset — the security-queue task claims "require PR reviews" but currently requires none.
5. **MEDIUM — Add the missing UI primitives (Task 2).** `card`, `dropdown-menu`, `sidebar`, and a `data-table` shell (e.g. base-ui/shadcn DataTable wrapping the existing `table.tsx`). These are imported by later dashboard tasks and will block them.
6. **MEDIUM/LOW — Wire Redis into the Next.js service or adjust the check (Task 5).** If web is intended to talk to Redis directly (e.g. for SSE failover), add a client + health route; otherwise the audit note should be closed out deliberately (SSE relay is the Redis consumer). Config prioritizes NextShare/route — verify against PRD intent.
7. **LOW — Re-add Dependabot (Task 17) if the security stance is intentional-only-custom.** If automated vuln PRs were disabled to cut noise, that's a decision — but then the Task.md checkbox should be re-worded, since "Dependabot enabled" is currently false.
8. **LOW — Decide migration ledger policy.** Either start tracking via `drizzle-kit migrate` going forward (introduce `__drizzle_migrations`), or accept `db:push` for dev-only; CI's `db:push` step implies push is the intended dev workflow, but a tracked ledger matters once ephemeral/CI databases and prod deploys exist. Also fix the stale path comment in `infra/init.sql` (says `apps/api/src/db`, actual is `apps/web/src/db`) and the `apps/agent` reference in `docs/SECRETS_MANAGEMENT.md`.

---

_Audited against `task/Task.md` (v4) Tasks 1–33 on branch `feat/epic-2-database-schema`. Task.md checkbox state: Tasks 1–32 `[x]`, Task 33 `[ ]`. This file reports observed reality for each; nothing here circles a capability that doesn't exist and nothing here "completes" a task._
