import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import postgres from "postgres";
import { test as setup } from "@playwright/test";
import { ROOT_DIR, getTestEnv, signSessionToken } from "./helpers/env";

const AUTH_DIR = resolve(ROOT_DIR, "tests/e2e/.auth");

interface SeedUser {
  email: string;
  username: string;
  token: string;
  /** storageState filename (without extension) written under tests/e2e/.auth/ */
  state: string;
  orgs: { slug: string; name: string; plan: string; id?: string }[];
  isSuperAdmin?: boolean;
}

const SEED_USERS: SeedUser[] = [
  // No orgs → /dashboard must redirect to the self-serve onboarding wizard.
  {
    email: "e2e-onboard@devorbit.test",
    username: "e2e-onboard",
    token: "e2e-session-token-onboard",
    state: "onboarding",
    orgs: [],
  },
  // Separate user so the create-org test can't race the redirect test
  // running concurrently in another browser project against the same DB.
  {
    email: "e2e-create@devorbit.test",
    username: "e2e-create",
    token: "e2e-session-token-create",
    state: "create",
    orgs: [],
  },
  {
    email: "e2e-billing@devorbit.test",
    username: "e2e-billing",
    token: "e2e-session-token-billing",
    state: "billing",
    orgs: [{ slug: "billing-org", name: "Billing Org", plan: "free" }],
  },
  {
    email: "e2e-sso@devorbit.test",
    username: "e2e-sso",
    token: "e2e-session-token-sso",
    state: "sso",
    orgs: [{ slug: "sso-enterprise", name: "SSO Enterprise", plan: "enterprise" }],
  },
  {
    email: "e2e-admin@devorbit.test",
    username: "e2e-admin",
    token: "e2e-session-token-admin",
    state: "admin",
    isSuperAdmin: true,
    orgs: [
      {
        id: "44444444-4444-4444-8444-444444444444",
        slug: "admin-preview-org",
        name: "Admin Preview Org",
        plan: "free",
      },
    ],
  },
];
async function recreateDatabase(adminUrl: string, dbName: string) {
  const admin = postgres(adminUrl, { max: 1, prepare: false, onnotice: () => {} });
  try {
    await admin.unsafe(`DROP DATABASE IF EXISTS ${dbName} WITH (FORCE)`);
    await admin.unsafe(`CREATE DATABASE ${dbName}`);
    console.log(`✅ Created ephemeral database "${dbName}"`);
  } finally {
    await admin.end();
  }
}

async function seed(databaseUrl: string, secret: string, legalVersion: string) {
  const sql = postgres(databaseUrl, { max: 1, prepare: false });
  try {
    const acceptedAt = new Date();
    const expiresAt = new Date(acceptedAt.getTime() + 30 * 24 * 60 * 60 * 1000);
    let githubId = 990_001;

    for (const user of SEED_USERS) {
      const [row] = await sql<{ id: string }[]>`
        INSERT INTO users (
          github_id, github_username, email, tos_accepted_at, privacy_accepted_at, legal_document_version, is_super_admin
        )
        VALUES (${String(githubId++)}, ${user.username}, ${user.email}, ${acceptedAt}, ${acceptedAt}, ${legalVersion}, ${user.isSuperAdmin ?? false})
        RETURNING id`;

      await sql`
        INSERT INTO sessions (user_id, token, expires_at)
        VALUES (${row.id}, ${user.token}, ${expiresAt})`;

      for (const org of user.orgs) {
        const orgId =
          org.id ??
          (org.slug === "billing-org"
            ? "11111111-1111-1111-1111-111111111111"
            : "22222222-2222-2222-2222-222222222222");

        await sql`
          INSERT INTO orgs (id, name, slug, plan, onboarding_completed)
          VALUES (${orgId}, ${org.name}, ${org.slug}, ${org.plan}, true)`;
        await sql`
          INSERT INTO org_memberships (org_id, user_id, role)
          VALUES (${orgId}, ${row.id}, 'owner')`;

        if (org.slug === "admin-preview-org") {
          await sql`
            INSERT INTO feature_flags (key, description, is_enabled)
            VALUES ('admin-smoke-preview', 'Preview flag for the admin UI smoke test.', true)`;
          await sql`
            INSERT INTO org_feature_overrides (org_id, feature_key, is_enabled)
            VALUES (${orgId}, 'admin-smoke-preview', false)`;
        }

        if (org.slug === "billing-org") {
          const repoId = "aaaaaaaa-bbbb-cccc-dddd-111111111111";
          const issueId = "bbbbbbbb-cccc-dddd-eeee-111111111111";

          await sql`
            INSERT INTO repos (id, org_id, github_repo_id, full_name, default_branch, is_active, ingestion_status)
            VALUES (${repoId}, ${orgId}, '999001', 'billing-org/sample-repo', 'main', true, 'ready')`;

          await sql`
            INSERT INTO issues (id, repo_id, github_issue_id, github_issue_number, title, body, state, author_github_username, ai_triage)
            VALUES (
              ${issueId},
              ${repoId},
              '888001',
              1,
              'Fix authentication timeout bug',
              'Session tokens expire prematurely in Safari.',
              'open',
              'octocat',
              ${sql.json({
                classification: "bug",
                type: "bug",
                difficulty: "easy",
                priority: "high",
                confidence: 0.95,
                summary: "Fix session token expiry issue",
              })}
            )`;

          const planPayload = {
            summary: "Update session expiration and refresh token logic",
            steps: [
              {
                id: "s1",
                description: "Refactor session timeout duration",
                files: ["src/auth/session.ts"],
                estimatedLines: 25,
              },
              {
                id: "s2",
                description: "Add unit tests for expiration",
                files: ["tests/auth.test.ts"],
                estimatedLines: 40,
              },
            ],
            testingStrategy: "Run vitest auth test suite",
            estimatedTotalLines: 65,
            riskAssessment: { blastRadius: "low" },
          };

          // 1. Run awaiting approval with plan
          await sql`
            INSERT INTO runs (id, repo_id, issue_id, triggered_by_user_id, status, model_name, plan)
            VALUES (
              '11111111-aaaa-bbbb-cccc-111111111111',
              ${repoId},
              ${issueId},
              ${row.id},
              'awaiting_approval',
              'gpt-4o',
              ${sql.json(planPayload)}
            )`;

          // 2. Active run with live event logs & snapshots
          await sql`
            INSERT INTO runs (id, repo_id, issue_id, triggered_by_user_id, status, model_name, total_cost)
            VALUES (
              '22222222-aaaa-bbbb-cccc-222222222222',
              ${repoId},
              ${issueId},
              ${row.id},
              'executing',
              'gpt-4o',
              '0.004200'
            )`;

          const [event1] = await sql<{ id: string }[]>`
            INSERT INTO agent_event_logs (run_id, org_id, repo_id, event_type, summary_text, actor_id, cost_delta)
            VALUES (
              '22222222-aaaa-bbbb-cccc-222222222222',
              ${orgId},
              ${repoId},
              'agent_step',
              'Cloning repository into sandbox',
              ${row.id},
              '0.001000'
            )
            RETURNING id`;

          await sql`
            INSERT INTO agent_event_logs (run_id, org_id, repo_id, event_type, summary_text, actor_id, cost_delta)
            VALUES (
              '22222222-aaaa-bbbb-cccc-222222222222',
              ${orgId},
              ${repoId},
              'agent_step',
              'Applying patch to src/auth/session.ts',
              ${row.id},
              '0.002200'
            )`;

          await sql`
            INSERT INTO agent_event_logs (run_id, org_id, repo_id, event_type, summary_text, actor_id, cost_delta)
            VALUES (
              '22222222-aaaa-bbbb-cccc-222222222222',
              ${orgId},
              ${repoId},
              'tests_run',
              'Running vitest test suite',
              ${row.id},
              '0.001000'
            )`;

          await sql`
            INSERT INTO run_snapshots (event_id, run_id, step_number, repo_commit_sha, full_system_prompt, full_user_prompt, retrieved_rag_chunks, model_name, model_parameters, raw_llm_response)
            VALUES (
              ${event1.id},
              '22222222-aaaa-bbbb-cccc-222222222222',
              1,
              'a1b2c3d4e5f67890123456789012345678901234',
              'You are an autonomous AI coding agent.',
              ${JSON.stringify([{ role: "user", content: "Fix session expiry bug" }])},
              ${sql.json([
                {
                  filePath: "src/auth/session.ts",
                  startLine: 1,
                  endLine: 45,
                  score: 0.92,
                  content: "export function validateSession() {}",
                },
              ])},
              'gpt-4o',
              ${sql.json({ temperature: 0.2 })},
              'I will update session.ts to handle expiry gracefully.'
            )`;

          // 3. Completed run requested by a user outside the owning organization
          await sql`
            INSERT INTO runs (id, repo_id, issue_id, triggered_by_user_id, status, model_name, pr_url, pr_number, total_cost)
            VALUES (
              '33333333-aaaa-bbbb-cccc-333333333333',
              ${repoId},
              ${issueId},
              (SELECT id FROM users WHERE email = 'e2e-onboard@devorbit.test'),
              'completed',
              'gpt-4o',
              'https://github.com/billing-org/sample-repo/pull/42',
              42,
              '0.012500'
            )`;
        }
      }

      writeStorageState(user.state, user.token, secret, expiresAt);
      console.log(`✅ Seeded user ${user.username} (${user.orgs.length} orgs)`);
    }
  } finally {
    await sql.end();
  }
}

function writeStorageState(name: string, token: string, secret: string, expiresAt: Date) {
  const state = {
    cookies: [
      {
        name: "better-auth.session_token",
        value: signSessionToken(token, secret),
        domain: "localhost",
        path: "/",
        httpOnly: true,
        secure: false,
        sameSite: "Lax" as const,
        expires: Math.floor(expiresAt.getTime() / 1000),
      },
    ],
    origins: [],
  };
  writeFileSync(resolve(AUTH_DIR, `${name}.json`), JSON.stringify(state));
}

setup("seed ephemeral database and auth storage states", async () => {
  const env = getTestEnv();
  Object.assign(process.env, env);

  const databaseUrl = env.DATABASE_URL;
  if (!databaseUrl) throw new Error("DATABASE_URL missing in .env.test");
  const dbName = env.E2E_DB_NAME ?? "devorbyx_e2e";
  const adminUrl = databaseUrl.replace(/\/[^/]+$/, "/postgres");

  mkdirSync(AUTH_DIR, { recursive: true });
  await recreateDatabase(adminUrl, dbName);

  // ponytail: shell out to bun instead of importing migrate.ts — it references
  // import.meta, which is a parse error under Playwright's CJS transpile.
  const migrateResult = spawnSync("bun", ["run", "src/migrate.ts"], {
    cwd: resolve(ROOT_DIR, "packages/db"),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (migrateResult.status !== 0)
    throw new Error(`Migrations failed (exit ${migrateResult.status})`);

  await seed(
    databaseUrl,
    env.BETTER_AUTH_SECRET || env.AUTH_SECRET || "",
    env.NEXT_PUBLIC_CURRENT_LEGAL_VERSION
  );
});
