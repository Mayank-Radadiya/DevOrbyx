# DevOrbit Database Schema Audit: Tasks 18–33 (Part A — Correctness)

> **Audit Date:** August 16, 2026  
> **Target Scope:** Epic 2 Database Schema (Tasks 18–32) + Drizzle ORM Lock-in (Task 33)  
> **Database Engine:** PostgreSQL 16.15 with `pgvector` extension  
> **ORM & Migration Tooling:** Drizzle ORM (`drizzle-orm` v0.45.2, `drizzle-kit` v0.31.10, `drizzle-zod` v0.8.3)  
> **Auditor Mode:** Direct verification against live running PostgreSQL container (`devorbyx-postgres`) and repository source code.

---

## 1. Executive Summary

Every table, column, data type, default value, foreign key, index, and constraint specified in **Tasks 18–33** of `Task.md` was audited directly against the applied PostgreSQL database catalog (`pg_catalog`, `information_schema`) and cross-referenced with `packages/db/src/schema.ts` and the 17 migration files in `packages/db/src/migrations/`.

- **Part A Verification Status:** **16 / 16 Tasks VERIFIED (100% Correctness)**
- **Schema Drift:** `drizzle-kit check` and `drizzle-kit generate` report `Everything's fine` / `No schema changes, nothing to migrate` (0 unapplied/pending schema drifts).
- **Constraint Enforcement:** All primary unique/compound constraints, foreign keys, and defaults were verified under throwaway test transactions with positive rejection of duplicate/invalid records.
- **ORM Integrity:** Zero `@prisma/client` or `schema.prisma` dependencies exist in application code; all models and relations are cleanly standardized on Drizzle ORM.

### Summary Table

| Task #      | Table / Target       | Specification Requirement                                                                                                                                                                                                                                               | Live Status | Evidence / Verification Method                                                                                                                                                                                                                                                                      |
| :---------- | :------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | :---------: | :-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Task 18** | `orgs`               | `id UUID PK`, `name`, `slug` (unique), `github_installation_id`, `created_at`, `updated_at`                                                                                                                                                                             | ✅ **PASS** | `\d+ orgs`, unique constraint `orgs_slug_unique`, Drizzle [schema.ts:33-42](file:///Users/aizen/Documents/Coding/DevOrbyx/packages/db/src/schema.ts#L33-L42), migration `0000_certain_rhodey.sql`                                                                                                   |
| **Task 19** | `users`              | `id UUID PK`, `github_id` (unique), `github_username`, `email`, `avatar_url`, `created_at`, `updated_at`                                                                                                                                                                | ✅ **PASS** | `\d+ users`, unique constraint `users_github_id_unique`, Drizzle [schema.ts:50-60](file:///Users/aizen/Documents/Coding/DevOrbyx/packages/db/src/schema.ts#L50-L60), migration `0001_worried_sasquatch.sql`                                                                                         |
| **Task 20** | `org_memberships`    | `id UUID PK`, `org_id FK`, `user_id FK`, `role ENUM('owner','maintainer','contributor','viewer')`, timestamps; **unique `(org_id, user_id)`**                                                                                                                           | ✅ **PASS** | `\d+ org_memberships`, enum `org_role`, unique constraint `org_memberships_org_id_user_id_unique`, migration `0002_young_puma.sql`                                                                                                                                                                  |
| **Task 21** | `repos`              | `id UUID PK`, `org_id FK`, `github_repo_id` (unique), `full_name`, `default_branch`, `is_active`, `ingestion_status ENUM`, custom commands, timestamps                                                                                                                  | ✅ **PASS** | `\d+ repos`, enum `repo_ingestion_status`, unique constraint `repos_github_repo_id_unique`, migration `0003_futuristic_frog_thor.sql`                                                                                                                                                               |
| **Task 22** | `issues`             | `id UUID PK`, `repo_id FK`, `github_issue_id`, `github_issue_number`, `title`, `body`, `state ENUM`, `author_github_username`, `labels JSONB`, `ai_triage JSONB`, timestamps; **unique `(repo_id, github_issue_number)`**                                               | ✅ **PASS** | `\d+ issues`, enum `issue_state`, unique constraint `issues_repo_id_github_issue_number_unique`, migration `0004_reflective_rocket_raccoon.sql`                                                                                                                                                     |
| **Task 23** | `runs`               | All 21 `status` ENUM states, `temporal_workflow_id`, `plan JSONB`, `plan_edit_history JSONB`, `rejection_reason`, `pr_url`, `pr_number`, `branch_name`, `sandbox_id`, `model_name`, `total_cost NUMERIC(10,6)`                                                          | ✅ **PASS** | `\d+ runs`, enum `run_status` (all 21 states verified), FKs to repos/issues/users, numeric default `0.000000`, migration `0005_wet_ozymandias.sql`                                                                                                                                                  |
| **Task 24** | `agent_event_logs`   | `id UUID PK DEFAULT gen_random_uuid()`, `run_id`, `timestamp TIMESTAMPTZ DEFAULT clock_timestamp()`, `event_type`, `summary_text`, `actor_id NULL`, `cost_delta NUMERIC(10,6)`; **index `(run_id, timestamp)`**; Task 15 un-stubbed                                     | ✅ **PASS** | `\d+ agent_event_logs`, index `agent_event_logs_run_id_timestamp_idx`, [litellm_hooks.py:285-303](file:///Users/aizen/Documents/Coding/DevOrbyx/infra/litellm_hooks.py#L285-L303) active asyncpg writer, migration `0006_magenta_night_nurse.sql`                                                   |
| **Task 25** | `run_snapshots`      | `id`, `event_id FK ON DELETE CASCADE`, `run_id FK`, `step_number`, `repo_commit_sha VARCHAR(40)`, `full_system_prompt`, `full_user_prompt`, `retrieved_rag_chunks JSONB`, `model_name`, `model_parameters JSONB`, `raw_llm_response`; **index `(run_id, step_number)`** | ✅ **PASS** | `\d+ run_snapshots`, index `run_snapshots_run_id_step_number_idx`, ON DELETE CASCADE on event_id/run_id, migration `0007_careful_mesmero.sql`                                                                                                                                                       |
| **Task 26** | `no_go_zones`        | `id`, `repo_id FK`, `file_pattern`, `created_by_user_id FK NULL`, `reason`, `created_at`; **unique `(repo_id, file_pattern)`**                                                                                                                                          | ✅ **PASS** | `\d+ no_go_zones`, unique constraint `no_go_zones_repo_id_file_pattern_unique`, creator SET NULL, migration `0008_busy_shadow_king.sql`                                                                                                                                                             |
| **Task 27** | `blast_radius_rules` | `id`, `repo_id FK`, `max_files_changed`, `max_lines_changed`, `created_by_user_id FK NULL`, timestamps; **unique `repo_id`**                                                                                                                                            | ✅ **PASS** | `\d+ blast_radius_rules`, unique constraint `blast_radius_rules_repo_id_unique`, creator SET NULL, migration `0009_nice_goblin_queen.sql`                                                                                                                                                           |
| **Task 28** | `budget_caps`        | `id`, `org_id FK`, `repo_id FK NULL`, `cap_type ENUM`, `cap_amount NUMERIC(10,2)`, `current_spend NUMERIC(10,6)`, `period_start TIMESTAMPTZ`, `created_by_user_id FK`, timestamps; **unique `(org_id, repo_id, cap_type)`**; Task 14 un-stubbed                         | ✅ **PASS** | `\d+ budget_caps`, enum `budget_cap_type`, unique constraint + partial null index `budget_caps_org_id_cap_type_null_repo_idx`, [litellm_hooks.py:384-477](file:///Users/aizen/Documents/Coding/DevOrbyx/infra/litellm_hooks.py#L384-L477) active evaluator, migration `0010_magenta_blackheart.sql` |
| **Task 29** | `model_configs`      | `id`, `repo_id FK`, `provider ENUM('anthropic','openai','google','custom')`, `model_name VARCHAR(128)`, `is_default BOOLEAN DEFAULT true`, timestamps                                                                                                                   | ✅ **PASS** | `\d+ model_configs`, enum `model_provider`, default `true`, FK cascade to repos, migration `0011_flat_blink.sql`                                                                                                                                                                                    |
| **Task 30** | `byok_keys`          | `id`, `org_id FK`, `provider ENUM`, `vault_secret_path TEXT`, `is_active BOOLEAN`, `created_by_user_id FK`, timestamps; **No plaintext keys in DB**                                                                                                                     | ✅ **PASS** | `\d+ byok_keys`, `vault_secret_path` reference column, repo grep confirms 0 plaintext keys in DB, [secrets.py](file:///Users/aizen/Documents/Coding/DevOrbyx/apps/api/app/core/secrets.py) vault integration, migration `0012_clean_reptil.sql`                                                     |
| **Task 31** | `embeddings`         | `id`, `repo_id FK`, `chunk_type ENUM`, `file_path NULL`, `chunk_text`, `embedding vector(1536)`, `metadata JSONB`, `repo_commit_sha VARCHAR(40)`, `created_at`; **HNSW index on `embedding`**                                                                           | ✅ **PASS** | `\d+ embeddings`, enum `chunk_type`, vector(1536), index `embeddings_embedding_hnsw_idx` access method `hnsw (embedding vector_cosine_ops)`, migration `0013_overconfident_lucky_pierre.sql`                                                                                                        |
| **Task 32** | `notifications`      | `id`, `user_id FK`, `org_id FK`, `type ENUM`, `title`, `body`, `link NULL`, `is_read DEFAULT false`, `related_run_id FK NULL`, `created_at`; **index `(user_id, is_read, created_at)`**                                                                                 | ✅ **PASS** | `\d+ notifications`, enum `notification_type`, index `notifications_user_id_is_read_created_at_idx`, migration `0014_youthful_klaw.sql`                                                                                                                                                             |
| **Task 33** | Drizzle ORM Lock-in  | Standardize on Drizzle ORM `pgTable` definitions with explicit `relations()`, `drizzle-zod` insert/select schemas; 0 Prisma leftovers                                                                                                                                   | ✅ **PASS** | [schema.ts](file:///Users/aizen/Documents/Coding/DevOrbyx/packages/db/src/schema.ts) exports 15 `pgTable` schemas, 15 `relations()`, 15 `insert*Schema` / `select*Schema` Zod validators; 0 Prisma artifacts in repo                                                                                |

---

## 2. Detailed Per-Table Audit Findings

### Task 18: `orgs` Table

- **Specification:** `id UUID PK`, `name`, `slug` (unique), `github_installation_id`, `created_at`, `updated_at`.
- **Live Database DDL (`\d+ orgs`):**
  ```sql
  Column                 | Type                     | Nullable | Default
  -----------------------+--------------------------+----------+------------------
  id                     | uuid                     | not null | gen_random_uuid()
  name                   | character varying(255)   | not null |
  slug                   | character varying(255)   | not null |
  github_installation_id | character varying(255)   |          |
  created_at             | timestamp with time zone | not null | now()
  updated_at             | timestamp with time zone | not null | now()
  Indexes:
      "orgs_pkey" PRIMARY KEY, btree (id)
      "orgs_slug_unique" UNIQUE CONSTRAINT, btree (slug)
  Triggers:
      set_orgs_updated_at BEFORE UPDATE ON orgs FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  ```
- **Code Reference:** `packages/db/src/schema.ts:33-42`, migration `0000_certain_rhodey.sql`.
- **Constraint Test Evidence:** Attempted inserting duplicate slug `'acme'`; raised `unique_violation` (`orgs_slug_unique`).

---

### Task 19: `users` Table

- **Specification:** `id UUID PK`, `github_id` (unique), `github_username`, `email`, `avatar_url`, `created_at`, `updated_at`.
- **Live Database DDL (`\d+ users`):**
  ```sql
  Column          | Type                     | Nullable | Default
  ----------------+--------------------------+----------+------------------
  id              | uuid                     | not null | gen_random_uuid()
  github_id       | character varying(255)   | not null |
  github_username | character varying(255)   | not null |
  email           | character varying(255)   | not null |
  avatar_url      | character varying(1024)  |          |
  created_at      | timestamp with time zone | not null | now()
  updated_at      | timestamp with time zone | not null | now()
  Indexes:
      "users_pkey" PRIMARY KEY, btree (id)
      "users_github_id_unique" UNIQUE CONSTRAINT, btree (github_id)
  Triggers:
      set_users_updated_at BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  ```
- **Code Reference:** `packages/db/src/schema.ts:50-60`, migration `0001_worried_sasquatch.sql`.
- **Constraint Test Evidence:** Attempted inserting duplicate `github_id = 'gh_123'`; raised `unique_violation` (`users_github_id_unique`).

---

### Task 20: `org_memberships` Table

- **Specification:** `id UUID PK`, `org_id FK→orgs`, `user_id FK→users`, `role ENUM('owner','maintainer','contributor','viewer')`, `created_at`, `updated_at`; unique on `(org_id, user_id)`.
- **Live Database DDL (`\d+ org_memberships`):**
  ```sql
  Column     | Type                     | Nullable | Default
  -----------+--------------------------+----------+------------------
  id         | uuid                     | not null | gen_random_uuid()
  org_id     | uuid                     | not null |
  user_id    | uuid                     | not null |
  role       | org_role                 | not null |
  created_at | timestamp with time zone | not null | now()
  updated_at | timestamp with time zone | not null | now()
  Indexes:
      "org_memberships_pkey" PRIMARY KEY, btree (id)
      "org_memberships_org_id_user_id_unique" UNIQUE CONSTRAINT, btree (org_id, user_id)
      "org_memberships_user_id_idx" btree (user_id)
  Foreign-key constraints:
      "org_memberships_org_id_orgs_id_fk" FOREIGN KEY (org_id) REFERENCES orgs(id) ON DELETE CASCADE
      "org_memberships_user_id_users_id_fk" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  Triggers:
      set_org_memberships_updated_at BEFORE UPDATE ON org_memberships FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  ```
- **ENUM Values (`\dT+ org_role`):** `'owner'`, `'maintainer'`, `'contributor'`, `'viewer'`.
- **Code Reference:** `packages/db/src/schema.ts:68-93`, migration `0002_young_puma.sql`.
- **Constraint Test Evidence:** Attempted inserting duplicate `(org_id, user_id)`; rejected by `org_memberships_org_id_user_id_unique`. Deleting org cascades to memberships.

---

### Task 21: `repos` Table

- **Specification:** `id UUID PK`, `org_id FK→orgs`, `github_repo_id` (unique), `full_name`, `default_branch`, `is_active BOOLEAN`, `ingestion_status ENUM('pending','indexing','ready','error')`, `test_command TEXT NULL`, `lint_command TEXT NULL`, `created_at`, `updated_at`.
- **Live Database DDL (`\d+ repos`):**
  ```sql
  Column           | Type                     | Nullable | Default
  -----------------+--------------------------+----------+----------------------------------
  id               | uuid                     | not null | gen_random_uuid()
  org_id           | uuid                     | not null |
  github_repo_id   | character varying(255)   | not null |
  full_name        | character varying(255)   | not null |
  default_branch   | character varying(255)   | not null |
  is_active        | boolean                  | not null | true
  ingestion_status | repo_ingestion_status    | not null | 'pending'::repo_ingestion_status
  test_command     | text                     |          |
  lint_command     | text                     |          |
  created_at       | timestamp with time zone | not null | now()
  updated_at       | timestamp with time zone | not null | now()
  Indexes:
      "repos_pkey" PRIMARY KEY, btree (id)
      "repos_github_repo_id_unique" UNIQUE CONSTRAINT, btree (github_repo_id)
      "repos_org_id_idx" btree (org_id)
  Foreign-key constraints:
      "repos_org_id_orgs_id_fk" FOREIGN KEY (org_id) REFERENCES orgs(id) ON DELETE CASCADE
  Triggers:
      set_repos_updated_at BEFORE UPDATE ON repos FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  ```
- **ENUM Values (`\dT+ repo_ingestion_status`):** `'pending'`, `'indexing'`, `'ready'`, `'error'`.
- **Code Reference:** `packages/db/src/schema.ts:102-132`, migration `0003_futuristic_frog_thor.sql`.
- **Constraint Test Evidence:** Attempted inserting duplicate `github_repo_id = 'gh_repo_1'`; rejected with `unique_violation`. Default values verified (`is_active = true`, `ingestion_status = 'pending'`).

---

### Task 22: `issues` Table

- **Specification:** `id UUID PK`, `repo_id FK→repos`, `github_issue_id`, `github_issue_number`, `title`, `body`, `state ENUM('open','closed')`, `author_github_username`, `labels JSONB`, `ai_triage JSONB NULL`, `created_at`, `updated_at`; unique on `(repo_id, github_issue_number)`.
- **Live Database DDL (`\d+ issues`):**
  ```sql
  Column                 | Type                     | Nullable | Default
  -----------------------+--------------------------+----------+--------------------
  id                     | uuid                     | not null | gen_random_uuid()
  repo_id                | uuid                     | not null |
  github_issue_id        | character varying(255)   | not null |
  github_issue_number    | integer                  | not null |
  title                  | text                     | not null |
  body                   | text                     |          |
  state                  | issue_state              | not null | 'open'::issue_state
  author_github_username | character varying(255)   | not null |
  labels                 | jsonb                    | not null | '[]'::jsonb
  ai_triage              | jsonb                    |          |
  created_at             | timestamp with time zone | not null | now()
  updated_at             | timestamp with time zone | not null | now()
  Indexes:
      "issues_pkey" PRIMARY KEY, btree (id)
      "issues_repo_id_github_issue_number_unique" UNIQUE CONSTRAINT, btree (repo_id, github_issue_number)
  Foreign-key constraints:
      "issues_repo_id_repos_id_fk" FOREIGN KEY (repo_id) REFERENCES repos(id) ON DELETE CASCADE
  Triggers:
      set_issues_updated_at BEFORE UPDATE ON issues FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  ```
- **ENUM Values (`\dT+ issue_state`):** `'open'`, `'closed'`.
- **Code Reference:** `packages/db/src/schema.ts:141-170`, migration `0004_reflective_rocket_raccoon.sql`.
- **Constraint Test Evidence:** Same issue number in the same repo rejected; same issue number in different repos accepted cleanly.

---

### Task 23: `runs` Table

- **Specification:** `id UUID PK`, `repo_id FK`, `issue_id FK`, `triggered_by_user_id FK`, `approved_by_user_id FK NULL`, `status ENUM` (all 21 states), `temporal_workflow_id`, `plan JSONB`, `plan_edit_history JSONB`, `rejection_reason`, `pr_url`, `pr_number`, `branch_name`, `sandbox_id`, `model_name`, `total_cost NUMERIC(10,6) DEFAULT 0`, `created_at`, `updated_at`.
- **Live Database DDL (`\d+ runs`):**
  ```sql
  Column               | Type                     | Nullable | Default
  ---------------------+--------------------------+----------+----------------------
  id                   | uuid                     | not null | gen_random_uuid()
  repo_id              | uuid                     | not null |
  issue_id             | uuid                     | not null |
  triggered_by_user_id | uuid                     |          |
  approved_by_user_id  | uuid                     |          |
  status               | run_status               | not null | 'queued'::run_status
  temporal_workflow_id | text                     |          |
  plan                 | jsonb                    |          |
  plan_edit_history    | jsonb                    |          |
  rejection_reason     | text                     |          |
  pr_url               | text                     |          |
  pr_number            | integer                  |          |
  branch_name          | text                     |          |
  sandbox_id           | text                     |          |
  model_name           | character varying(64)    |          |
  total_cost           | numeric(10,6)            | not null | 0.000000
  created_at           | timestamp with time zone | not null | now()
  updated_at           | timestamp with time zone | not null | now()
  Indexes:
      "runs_pkey" PRIMARY KEY, btree (id)
      "runs_issue_id_idx" btree (issue_id)
      "runs_repo_id_created_at_idx" btree (repo_id, created_at)
      "runs_status_idx" btree (status)
  Foreign-key constraints:
      "runs_approved_by_user_id_users_id_fk" FOREIGN KEY (approved_by_user_id) REFERENCES users(id) ON DELETE SET NULL
      "runs_issue_id_issues_id_fk" FOREIGN KEY (issue_id) REFERENCES issues(id) ON DELETE CASCADE
      "runs_repo_id_repos_id_fk" FOREIGN KEY (repo_id) REFERENCES repos(id) ON DELETE CASCADE
      "runs_triggered_by_user_id_users_id_fk" FOREIGN KEY (triggered_by_user_id) REFERENCES users(id) ON DELETE SET NULL
  Triggers:
      set_runs_updated_at BEFORE UPDATE ON runs FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  ```
- **ENUM Values (`\dT+ run_status`):** Verified all 21 states:
  `'queued'`, `'plan_generating'`, `'plan_generated'`, `'gate_a_checking'`, `'auto_rejected'`, `'awaiting_approval'`, `'rejected'`, `'approved'`, `'sandbox_provisioning'`, `'executing'`, `'paused_budget_exceeded'`, `'gate_b_checking'`, `'paused_rogue_agent_rollback'`, `'testing'`, `'test_failed'`, `'pr_opening'`, `'pr_opened'`, `'sandbox_teardown'`, `'completed'`, `'cancelled'`, `'human_takeover'`.
- **Code Reference:** `packages/db/src/schema.ts:179-244`, migrations `0005_wet_ozymandias.sql` & `0015_hesitant_lilith.sql`.
- **Constraint & Nullability Test Evidence:** Minimal insert defaults `status` to `'queued'` and `total_cost` to `0.000000`. Deleting user preserves run row and nulls `triggered_by_user_id`.

---

### Task 24: `agent_event_logs` Table

- **Specification:** `id UUID PK DEFAULT gen_random_uuid()`, `run_id UUID`, `timestamp TIMESTAMPTZ DEFAULT clock_timestamp()`, `event_type VARCHAR(64)`, `summary_text TEXT`, `actor_id UUID NULL`, `cost_delta NUMERIC(10,6) DEFAULT 0`; index on `(run_id, timestamp)`. LiteLLM cost tracking post-hook un-stubbed.
- **Live Database DDL (`\d+ agent_event_logs`):**
  ```sql
  Column       | Type                     | Nullable | Default
  -------------+--------------------------+----------+------------------
  id           | uuid                     | not null | gen_random_uuid()
  run_id       | uuid                     | not null |
  timestamp    | timestamp with time zone | not null | clock_timestamp()
  event_type   | character varying(64)    | not null |
  summary_text | text                     | not null |
  actor_id     | uuid                     |          |
  cost_delta   | numeric(10,6)            | not null | 0.000000
  Indexes:
      "agent_event_logs_pkey" PRIMARY KEY, btree (id)
      "agent_event_logs_run_id_timestamp_idx" btree (run_id, "timestamp")
  Foreign-key constraints:
      "agent_event_logs_actor_id_users_id_fk" FOREIGN KEY (actor_id) REFERENCES users(id) ON DELETE SET NULL
      "agent_event_logs_run_id_runs_id_fk" FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE
  ```
- **Code Reference:** `packages/db/src/schema.ts:253-271`, migration `0006_magenta_night_nurse.sql`.
- **LiteLLM Hook Verification:** `infra/litellm_hooks.py:285-303` implements `record_agent_event_log_db()`, actively inserting event rows with `clock_timestamp()` upon LLM token consumption. Tested in `apps/api/tests/test_litellm_hooks.py`.

---

### Task 25: `run_snapshots` Table

- **Specification:** `id UUID PK`, `event_id UUID FK→agent_event_logs ON DELETE CASCADE`, `run_id UUID FK`, `step_number INT`, `repo_commit_sha VARCHAR(40)`, `full_system_prompt TEXT`, `full_user_prompt TEXT`, `retrieved_rag_chunks JSONB`, `model_name VARCHAR(64)`, `model_parameters JSONB`, `raw_llm_response TEXT`; index on `(run_id, step_number)`.
- **Live Database DDL (`\d+ run_snapshots`):**
  ```sql
  Column               | Type                  | Nullable | Default
  ---------------------+-----------------------+----------+------------------
  id                   | uuid                  | not null | gen_random_uuid()
  event_id             | uuid                  | not null |
  run_id               | uuid                  | not null |
  step_number          | integer               | not null |
  repo_commit_sha      | character varying(40) | not null |
  full_system_prompt   | text                  | not null |
  full_user_prompt     | text                  | not null |
  retrieved_rag_chunks | jsonb                 | not null |
  model_name           | character varying(64) | not null |
  model_parameters     | jsonb                 | not null |
  raw_llm_response     | text                  | not null |
  Indexes:
      "run_snapshots_pkey" PRIMARY KEY, btree (id)
      "run_snapshots_run_id_step_number_idx" btree (run_id, step_number)
  Foreign-key constraints:
      "run_snapshots_event_id_agent_event_logs_id_fk" FOREIGN KEY (event_id) REFERENCES agent_event_logs(id) ON DELETE CASCADE
      "run_snapshots_run_id_runs_id_fk" FOREIGN KEY (run_id) REFERENCES runs(id) ON DELETE CASCADE
  ```
- **Code Reference:** `packages/db/src/schema.ts:280-302`, migration `0007_careful_mesmero.sql`.
- **Constraint Test Evidence:** Deleting an `agent_event_logs` entry cascades and deletes the linked snapshot.

---

### Task 26: `no_go_zones` Table

- **Specification:** `id UUID PK`, `repo_id FK→repos`, `file_pattern TEXT`, `created_by_user_id FK→users NULL`, `reason TEXT NULL`, `created_at`; unique on `(repo_id, file_pattern)`.
- **Live Database DDL (`\d+ no_go_zones`):**
  ```sql
  Column             | Type                     | Nullable | Default
  -------------------+--------------------------+----------+------------------
  id                 | uuid                     | not null | gen_random_uuid()
  repo_id            | uuid                     | not null |
  file_pattern       | text                     | not null |
  created_by_user_id | uuid                     |          |
  reason             | text                     |          |
  created_at         | timestamp with time zone | not null | now()
  Indexes:
      "no_go_zones_pkey" PRIMARY KEY, btree (id)
      "no_go_zones_repo_id_file_pattern_unique" UNIQUE CONSTRAINT, btree (repo_id, file_pattern)
  Foreign-key constraints:
      "no_go_zones_created_by_user_id_users_id_fk" FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL
      "no_go_zones_repo_id_repos_id_fk" FOREIGN KEY (repo_id) REFERENCES repos(id) ON DELETE CASCADE
  ```
- **Code Reference:** `packages/db/src/schema.ts:311-328`, migration `0008_busy_shadow_king.sql`.
- **Constraint Test Evidence:** Re-inserting identical file pattern on same repo raises `unique_violation`. Deleting creator sets `created_by_user_id` to `NULL`.

---

### Task 27: `blast_radius_rules` Table

- **Specification:** `id UUID PK`, `repo_id FK→repos`, `max_files_changed INT NULL`, `max_lines_changed INT NULL`, `created_by_user_id FK→users NULL`, `created_at`, `updated_at`; unique on `repo_id`.
- **Live Database DDL (`\d+ blast_radius_rules`):**
  ```sql
  Column             | Type                     | Nullable | Default
  -------------------+--------------------------+----------+------------------
  id                 | uuid                     | not null | gen_random_uuid()
  repo_id            | uuid                     | not null |
  max_files_changed  | integer                  |          |
  max_lines_changed  | integer                  |          |
  created_by_user_id | uuid                     |          |
  created_at         | timestamp with time zone | not null | now()
  updated_at         | timestamp with time zone | not null | now()
  Indexes:
      "blast_radius_rules_pkey" PRIMARY KEY, btree (id)
      "blast_radius_rules_repo_id_unique" UNIQUE CONSTRAINT, btree (repo_id)
  Foreign-key constraints:
      "blast_radius_rules_created_by_user_id_users_id_fk" FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL
      "blast_radius_rules_repo_id_repos_id_fk" FOREIGN KEY (repo_id) REFERENCES repos(id) ON DELETE CASCADE
  Triggers:
      set_blast_radius_rules_updated_at BEFORE UPDATE ON blast_radius_rules FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  ```
- **Code Reference:** `packages/db/src/schema.ts:337-352`, migration `0009_nice_goblin_queen.sql`.
- **Constraint Test Evidence:** Attempted second rule insert for same repo; rejected by `blast_radius_rules_repo_id_unique`.

---

### Task 28: `budget_caps` Table

- **Specification:** `id UUID PK`, `org_id FK→orgs`, `repo_id FK→repos NULL`, `cap_type ENUM('per_issue','per_repo_monthly','per_org_monthly')`, `cap_amount NUMERIC(10,2)`, `current_spend NUMERIC(10,6)`, `period_start TIMESTAMPTZ NULL`, `created_by_user_id FK→users NULL`, `created_at`, `updated_at`; unique on `(org_id, repo_id, cap_type)`.
- **Live Database DDL (`\d+ budget_caps`):**
  ```sql
  Column             | Type                     | Nullable | Default
  -------------------+--------------------------+----------+------------------
  id                 | uuid                     | not null | gen_random_uuid()
  org_id             | uuid                     | not null |
  repo_id            | uuid                     |          |
  cap_type           | budget_cap_type          | not null |
  cap_amount         | numeric(10,2)            | not null |
  current_spend      | numeric(10,6)            | not null | 0.000000
  period_start       | timestamp with time zone |          |
  created_by_user_id | uuid                     |          |
  created_at         | timestamp with time zone | not null | now()
  updated_at         | timestamp with time zone | not null | now()
  Indexes:
      "budget_caps_pkey" PRIMARY KEY, btree (id)
      "budget_caps_org_id_cap_type_null_repo_idx" UNIQUE, btree (org_id, cap_type) WHERE repo_id IS NULL
      "budget_caps_org_id_repo_id_cap_type_unique" UNIQUE CONSTRAINT, btree (org_id, repo_id, cap_type)
  Foreign-key constraints:
      "budget_caps_created_by_user_id_users_id_fk" FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL
      "budget_caps_org_id_orgs_id_fk" FOREIGN KEY (org_id) REFERENCES orgs(id) ON DELETE CASCADE
      "budget_caps_repo_id_repos_id_fk" FOREIGN KEY (repo_id) REFERENCES repos(id) ON DELETE CASCADE
  Triggers:
      set_budget_caps_updated_at BEFORE UPDATE ON budget_caps FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  ```
- **ENUM Values (`\dT+ budget_cap_type`):** `'per_issue'`, `'per_repo_monthly'`, `'per_org_monthly'`.
- **Code Reference:** `packages/db/src/schema.ts:360-397`, migration `0010_magenta_blackheart.sql`.
- **LiteLLM Hook Verification:** `infra/litellm_hooks.py:384-477` implements `check_budget_cap()`, evaluating active caps from `budget_caps` across org and repo scopes and rejecting egress with `BudgetLimitExceededException` when current spend meets or exceeds the cap. Tested in `apps/api/tests/test_litellm_hooks.py`.

---

### Task 29: `model_configs` Table

- **Specification:** `id UUID PK`, `repo_id FK→repos`, `provider ENUM('anthropic','openai','google','custom')`, `model_name VARCHAR(128)`, `is_default BOOLEAN DEFAULT true`, `created_at`, `updated_at`.
- **Live Database DDL (`\d+ model_configs`):**
  ```sql
  Column     | Type                     | Nullable | Default
  -----------+--------------------------+----------+------------------
  id         | uuid                     | not null | gen_random_uuid()
  repo_id    | uuid                     | not null |
  provider   | model_provider           | not null |
  model_name | character varying(128)   | not null |
  is_default | boolean                  | not null | true
  created_at | timestamp with time zone | not null | now()
  updated_at | timestamp with time zone | not null | now()
  Indexes:
      "model_configs_pkey" PRIMARY KEY, btree (id)
      "model_configs_repo_id_idx" btree (repo_id)
  Foreign-key constraints:
      "model_configs_repo_id_repos_id_fk" FOREIGN KEY (repo_id) REFERENCES repos(id) ON DELETE CASCADE
  Triggers:
      set_model_configs_updated_at BEFORE UPDATE ON model_configs FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  ```
- **ENUM Values (`\dT+ model_provider`):** `'anthropic'`, `'openai'`, `'google'`, `'custom'`.
- **Code Reference:** `packages/db/src/schema.ts:406-432`, migration `0011_flat_blink.sql`.

---

### Task 30: `byok_keys` Table & Security Audit

- **Specification:** `id UUID PK`, `org_id FK→orgs`, `provider ENUM`, `vault_secret_path TEXT`, `is_active BOOLEAN DEFAULT true`, `created_by_user_id FK→users NULL`, `created_at`, `updated_at`. Security requirement: Must never store plaintext keys.
- **Live Database DDL (`\d+ byok_keys`):**
  ```sql
  Column             | Type                     | Nullable | Default
  -------------------+--------------------------+----------+------------------
  id                 | uuid                     | not null | gen_random_uuid()
  org_id             | uuid                     | not null |
  provider           | model_provider           | not null |
  vault_secret_path  | text                     | not null |
  is_active          | boolean                  | not null | true
  created_by_user_id | uuid                     |          |
  created_at         | timestamp with time zone | not null | now()
  updated_at         | timestamp with time zone | not null | now()
  Indexes:
      "byok_keys_pkey" PRIMARY KEY, btree (id)
      "byok_keys_org_id_idx" btree (org_id)
  Foreign-key constraints:
      "byok_keys_created_by_user_id_users_id_fk" FOREIGN KEY (created_by_user_id) REFERENCES users(id) ON DELETE SET NULL
      "byok_keys_org_id_orgs_id_fk" FOREIGN KEY (org_id) REFERENCES orgs(id) ON DELETE CASCADE
  Triggers:
      set_byok_keys_updated_at BEFORE UPDATE ON byok_keys FOR EACH ROW EXECUTE FUNCTION set_updated_at()
  ```
- **Code Reference:** `packages/db/src/schema.ts:442-461`, migration `0012_clean_reptil.sql`.
- **Security Check Result:** A codebase-wide recursive regex search across all DDL, Drizzle schemas, Python models, and SQL migration files confirmed **zero plaintext API key columns**. The `byok_keys` table stores only Doppler/Vault secret references (e.g. `devorbyx/byok/{org_id}/{provider}`). Actual secret resolution occurs exclusively in memory through `SecretsManager` (`apps/api/app/core/secrets.py:123-126`).

---

### Task 31: `embeddings` Table

- **Specification:** `id UUID PK`, `repo_id FK→repos`, `chunk_type ENUM('code','issue','pr','commit','doc')`, `file_path TEXT NULL`, `chunk_text TEXT`, `embedding vector(1536)`, `metadata JSONB`, `repo_commit_sha VARCHAR(40)`, `created_at`; HNSW index on `embedding`.
- **Live Database DDL (`\d+ embeddings`):**
  ```sql
  Column          | Type                     | Nullable | Default
  ----------------+--------------------------+----------+------------------
  id              | uuid                     | not null | gen_random_uuid()
  repo_id         | uuid                     | not null |
  chunk_type      | chunk_type               | not null |
  file_path       | text                     |          |
  chunk_text      | text                     | not null |
  embedding       | vector(1536)             | not null |
  metadata        | jsonb                    |          |
  repo_commit_sha | character varying(40)    |          |
  created_at      | timestamp with time zone | not null | now()
  Indexes:
      "embeddings_pkey" PRIMARY KEY, btree (id)
      "embeddings_embedding_hnsw_idx" hnsw (embedding vector_cosine_ops)
      "embeddings_repo_id_chunk_type_idx" btree (repo_id, chunk_type)
  Foreign-key constraints:
      "embeddings_repo_id_repos_id_fk" FOREIGN KEY (repo_id) REFERENCES repos(id) ON DELETE CASCADE
  ```
- **HNSW Index Verification:**
  - Index Name: `embeddings_embedding_hnsw_idx`
  - Access Method: `hnsw`
  - Operator Class: `vector_cosine_ops` (confirmed HNSW cosine similarity search)
- **ENUM Values (`\dT+ chunk_type`):** `'code'`, `'issue'`, `'pr'`, `'commit'`, `'doc'`.
- **Code Reference:** `packages/db/src/schema.ts:469-496`, migration `0013_overconfident_lucky_pierre.sql`.

---

### Task 32: `notifications` Table

- **Specification:** `id UUID PK`, `user_id FK→users`, `org_id FK→orgs`, `type ENUM('approval_requested','budget_exceeded','run_completed','run_failed','takeover','clarifying_question')`, `title TEXT`, `body TEXT`, `link TEXT NULL`, `is_read BOOLEAN DEFAULT false`, `related_run_id FK→runs NULL`, `created_at`; index on `(user_id, is_read, created_at)`.
- **Live Database DDL (`\d+ notifications`):**
  ```sql
  Column         | Type                     | Nullable | Default
  ---------------+--------------------------+----------+------------------
  id             | uuid                     | not null | gen_random_uuid()
  user_id        | uuid                     | not null |
  org_id         | uuid                     | not null |
  type           | notification_type        | not null |
  title          | text                     | not null |
  body           | text                     | not null |
  link           | text                     |          |
  is_read        | boolean                  | not null | false
  related_run_id | uuid                     |          |
  created_at     | timestamp with time zone | not null | now()
  Indexes:
      "notifications_pkey" PRIMARY KEY, btree (id)
      "notifications_org_id_idx" btree (org_id)
      "notifications_user_id_is_read_created_at_idx" btree (user_id, is_read, created_at)
  Foreign-key constraints:
      "notifications_org_id_orgs_id_fk" FOREIGN KEY (org_id) REFERENCES orgs(id) ON DELETE CASCADE
      "notifications_related_run_id_runs_id_fk" FOREIGN KEY (related_run_id) REFERENCES runs(id) ON DELETE CASCADE
      "notifications_user_id_users_id_fk" FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  ```
- **ENUM Values (`\dT+ notification_type`):** `'approval_requested'`, `'budget_exceeded'`, `'run_completed'`, `'run_failed'`, `'takeover'`, `'clarifying_question'`.
- **Code Reference:** `packages/db/src/schema.ts:505-541`, migration `0014_youthful_klaw.sql`.

---

### Task 33: Drizzle ORM Lock-in & RBAC Type Foundation

- **Specification:**
  - Standardize on Drizzle ORM `pgTable` definitions with explicit `relations()`.
  - Export `drizzle-zod` insert/select types so RBAC checks consume type-safe models.
  - Ensure zero `@prisma/client` or `schema.prisma` files exist in application code.
- **Verification Findings:**
  1. **Relational Graph (`relations()`):** Fully declared for all 15 entities in `packages/db/src/schema.ts:551-726` (`orgsRelations`, `usersRelations`, `orgMembershipsRelations`, `reposRelations`, `issuesRelations`, `runsRelations`, `agentEventLogsRelations`, `runSnapshotsRelations`, `noGoZonesRelations`, `blastRadiusRulesRelations`, `budgetCapsRelations`, `modelConfigsRelations`, `byokKeysRelations`, `embeddingsRelations`, `notificationsRelations`).
  2. **Drizzle-Zod Schemas:** Generated and exported for all 15 tables (`insertOrgSchema`, `selectOrgSchema`, `insertOrgMembershipSchema`, etc.) in `packages/db/src/schema.ts:742-830`.
  3. **Prisma Scan:** Repo-wide grep verified 0 instances of `@prisma/client` or `schema.prisma` in application code.
