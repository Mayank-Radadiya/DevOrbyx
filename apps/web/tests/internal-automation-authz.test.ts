import { afterEach, describe, expect, mock, spyOn, test } from "bun:test";
import crypto from "node:crypto";
import { getTableName, type SQL } from "drizzle-orm";
import { PgDialect, type PgTable } from "drizzle-orm/pg-core";
import { NextRequest } from "next/server";
import { featureFlags, guardrails, orgs, repos, runs, users } from "@devorbyx/db/schema";

const repoId = "00000000-0000-4000-8000-000000000001";
const runId = "00000000-0000-4000-8000-000000000002";
const branchName = "devorbit/run-fixture";
const testSecret = "batch-eight-test-internal-secret";
const originalSecret = process.env.INTERNAL_API_SECRET;
const dialect = new PgDialect();
const insert = mock(() => ({ values: mock(async () => {}) }));
const dispatchWebhookEvent = mock(async () => ({ matched: 0, delivered: 0, failed: 0 }));
const logGuardrailViolations = mock(async () => {});
const issueClient = {
  rest: {
    issues: {
      listComments: async () => ({ data: [] }),
      createComment: async () => ({ data: { id: 10 } }),
    },
  },
};

const select = mock(() => {
  const tables = new Set<string>();
  const query = {
    from(table: PgTable) {
      tables.add(getTableName(table));
      return query;
    },
    innerJoin(table: PgTable) {
      tables.add(getTableName(table));
      return query;
    },
    leftJoin(table: PgTable) {
      tables.add(getTableName(table));
      return query;
    },
    where(condition: SQL) {
      const { sql, params } = dialect.sqlToQuery(condition);
      return {
        then(resolve: (rows: object[]) => unknown) {
          return resolve([
            { id: "00000000-0000-4000-8000-000000000003", name: "Fixture", severity: "warning" },
          ]);
        },
        async limit() {
          // Fixture: the requested repository exists, but owns no matching run.
          // With an unscoped lookup the run is also visible by its standalone ID.
          if (tables.has("runs") && /"runs"\."repo_id"/.test(sql)) return [];
          if (tables.has("repos") && params.includes("fixture/repo")) {
            // In this fixture the same name is present under a prior installation.
            if (tables.has("orgs") && /"orgs"\."github_installation_id"/.test(sql)) return [];
            return [{ id: "old-repository", orgId: "other-organization" }];
          }
          return [
            {
              githubRepoId: "42",
              defaultBranch: "main",
              fullName: "fixture/repo",
              installationId: "123",
              githubId: "1",
              githubUsername: "fixture-user",
            },
          ];
        },
      };
    },
  };
  return query;
});
const github = mock((): typeof issueClient => {
  throw new Error("GitHub must remain untouched");
});
mock.module("@/db", () => ({
  db: { select, insert },
  featureFlags,
  guardrails,
  orgs,
  repos,
  runs,
  users,
}));
mock.module("@/lib/github", () => ({ getInstallationOctokit: github }));
mock.module("@/lib/features", () => ({ setFeatureFlag: mock(), setOrgFeatureOverride: mock() }));
mock.module("@/lib/maintenance", () => ({
  getMaintenanceMode: mock(),
  setMaintenanceMode: mock(),
}));
mock.module("@/lib/secrets", () => ({ secrets: {}, maskSecret: mock() }));
mock.module("@/lib/env", () => ({ getServerEnv: mock() }));
mock.module("@/lib/preview", () => ({ provisionPreview: mock() }));
mock.module("@/lib/security/guardrail-logger", () => ({ logGuardrailViolations }));
mock.module("@/lib/webhooks/dispatch", () => ({ dispatchWebhookEvent }));

import { verifyInternalApiSecret } from "@/lib/internal-auth";
import { GET as secretsHealth } from "@/app/api/health/secrets/route";
import { POST as toggleFeature } from "@/app/api/internal/features/toggle/route";
import { POST as triageIssue } from "@/app/api/internal/github/issues/triage/route";
import { POST as reviewPull } from "@/app/api/internal/github/pulls/review/route";
import { POST as cleanupRun } from "@/app/api/internal/repos/[repoId]/cleanup-run/route";
import { POST as createPr } from "@/app/api/internal/repos/[repoId]/create-pr/route";
import { GET as getStatus, POST as setStatus } from "@/app/api/internal/status/route";

afterEach(() => {
  if (originalSecret === undefined) delete process.env.INTERNAL_API_SECRET;
  else process.env.INTERNAL_API_SECRET = originalSecret;
  select.mockClear();
  github.mockClear();
  insert.mockClear();
  logGuardrailViolations.mockClear();
  dispatchWebhookEvent.mockClear();
});

function request(method: string, path: string, secret?: string, body?: object): NextRequest {
  const headers = new Headers();
  if (secret) headers.set("x-internal-secret", secret);
  return new NextRequest(`https://unit.test/api/${path}`, {
    method,
    headers,
    body: body && JSON.stringify(body),
  });
}

test("absent internal configuration never reaches credential comparison", () => {
  delete process.env.INTERNAL_API_SECRET;
  const compare = spyOn(crypto, "timingSafeEqual");
  try {
    // Synthetic header values verify that configuration is required before comparison.
    for (let length = 1; length <= 128; length += 1) {
      expect(verifyInternalApiSecret(request("GET", "health/secrets", "x".repeat(length)))).toBe(
        false
      );
    }
    expect(compare).not.toHaveBeenCalled();
  } finally {
    compare.mockRestore();
  }
});

describe.each([
  { method: "GET", path: "health/secrets", handler: secretsHealth },
  { method: "POST", path: "internal/features/toggle", handler: toggleFeature },
  { method: "POST", path: "internal/github/issues/triage", handler: triageIssue },
  { method: "POST", path: "internal/github/pulls/review", handler: reviewPull },
  { method: "POST", path: `internal/repos/${repoId}/cleanup-run`, handler: cleanupRun },
  { method: "POST", path: `internal/repos/${repoId}/create-pr`, handler: createPr },
  { method: "GET", path: "internal/status", handler: getStatus },
  { method: "POST", path: "internal/status", handler: setStatus },
])("$method /api/$path", ({ method, path, handler }) => {
  test.each([undefined, "incorrect-secret"])(
    "rejects missing or invalid credentials (%s)",
    async (secret) => {
      process.env.INTERNAL_API_SECRET = testSecret;
      expect((await handler(request(method, path, secret))).status).toBe(401);
      expect(select).not.toHaveBeenCalled();
      expect(github).not.toHaveBeenCalled();
    }
  );
});

test("PR publishing requires a run belonging to the target repository", async () => {
  process.env.INTERNAL_API_SECRET = testSecret;
  const response = await createPr(
    request("POST", `internal/repos/${repoId}/create-pr`, testSecret, {
      runId,
      branchName,
      title: "Test PR",
    })
  );
  expect(response.status).toBe(404);
  expect(github).not.toHaveBeenCalled();
});

test("run cleanup requires a matching run in the target repository", async () => {
  process.env.INTERNAL_API_SECRET = testSecret;
  const response = await cleanupRun(
    request("POST", `internal/repos/${repoId}/cleanup-run`, testSecret, {
      branchName,
      prNumber: 42,
    })
  );
  expect(response.status).toBe(404);
  expect(github).not.toHaveBeenCalled();
});

test("triage keeps its local action ledger within the publishing installation", async () => {
  process.env.INTERNAL_API_SECRET = testSecret;
  github.mockReturnValueOnce(issueClient);
  const response = await triageIssue(
    request("POST", "internal/github/issues/triage", testSecret, {
      installation_id: 123,
      repo_full_name: "fixture/repo",
      issue_number: 12,
      initial_response: "Fixture triage",
    })
  );
  expect(response.status).toBe(200);
  expect(insert).not.toHaveBeenCalled();
});

test("review keeps ledger, findings, and webhook delivery within the publishing installation", async () => {
  process.env.INTERNAL_API_SECRET = testSecret;
  github.mockReturnValueOnce(issueClient);
  const response = await reviewPull(
    request("POST", "internal/github/pulls/review", testSecret, {
      installation_id: 123,
      repo_full_name: "fixture/repo",
      pr_number: 12,
      commit_sha: "abc123",
      summary: "Fixture review",
      guardrail_violations: [{ name: "Fixture", message: "Fixture finding" }],
    })
  );
  expect(response.status).toBe(200);
  expect(insert).not.toHaveBeenCalled();
  expect(logGuardrailViolations).not.toHaveBeenCalled();
  expect(dispatchWebhookEvent).not.toHaveBeenCalled();
});
