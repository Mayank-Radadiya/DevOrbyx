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
  orgs: { slug: string; name: string; plan: string }[];
}

const SEED_USERS: SeedUser[] = [
  // No orgs → /dashboard must redirect to the create-organization flow.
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

async function seed(databaseUrl: string, secret: string) {
  const sql = postgres(databaseUrl, { max: 1, prepare: false });
  try {
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    let githubId = 990_001;

    for (const user of SEED_USERS) {
      const [row] = await sql<{ id: string }[]>`
        INSERT INTO users (github_id, github_username, email)
        VALUES (${String(githubId++)}, ${user.username}, ${user.email})
        RETURNING id`;

      await sql`
        INSERT INTO sessions (user_id, token, expires_at)
        VALUES (${row.id}, ${user.token}, ${expiresAt})`;

      for (const org of user.orgs) {
        const [orgRow] = await sql<{ id: string }[]>`
          INSERT INTO orgs (name, slug, plan, onboarding_completed)
          VALUES (${org.name}, ${org.slug}, ${org.plan}, true)
          RETURNING id`;
        await sql`
          INSERT INTO org_memberships (org_id, user_id, role)
          VALUES (${orgRow.id}, ${row.id}, 'owner')`;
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

  await seed(databaseUrl, env.BETTER_AUTH_SECRET || env.AUTH_SECRET || "");
});
