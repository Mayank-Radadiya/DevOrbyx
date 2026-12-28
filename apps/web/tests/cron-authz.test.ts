import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

const sweep = mock(async (_limit?: number) => []);
const cleanup = mock(async () => ({ cleaned: [] }));
mock.module("@/lib/pr_negotiation", () => ({ sweepNegotiationQueue: sweep }));
mock.module("@/lib/preview", () => ({ cleanupOrphanedPreviews: cleanup }));

import * as negotiation from "@/app/api/cron/negotiation-sweep/route";
import * as preview from "@/app/api/cron/preview-cleanup/route";

const originalSweepBatchSize = process.env.NEGOTIATION_SWEEP_BATCH_SIZE;
const originalSecret = process.env.CRON_SECRET;
const testSecret = "batch-eight-test-cron-secret";

beforeEach(() => {
  sweep.mockClear();
  cleanup.mockClear();
});
afterEach(() => {
  if (originalSecret === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = originalSecret;
  if (originalSweepBatchSize === undefined) delete process.env.NEGOTIATION_SWEEP_BATCH_SIZE;
  else process.env.NEGOTIATION_SWEEP_BATCH_SIZE = originalSweepBatchSize;
});

describe.each([
  { name: "negotiation-sweep", route: negotiation, job: sweep },
  { name: "preview-cleanup", route: preview, job: cleanup },
])("$name", ({ name, route, job }) => {
  test.each(["GET", "POST"] as const)("%s rejects missing server configuration", async (method) => {
    delete process.env.CRON_SECRET;
    const response = await route[method](
      new Request(`https://unit.test/api/cron/${name}`, { method })
    );
    expect(response.status).toBe(401);
    expect(job).not.toHaveBeenCalled();
  });

  test.each([
    { name: "missing credentials", headers: undefined },
    { name: "wrong legacy secret", headers: { "x-cron-secret": "fake" } },
    { name: "wrong bearer secret", headers: { authorization: "Bearer fake" } },
  ])("rejects $name", async ({ headers }) => {
    process.env.CRON_SECRET = testSecret;
    const response = await route.GET(
      new Request(`https://unit.test/api/cron/${name}`, {
        headers: headers as HeadersInit | undefined,
      })
    );
    expect(response.status).toBe(401);
    expect(job).not.toHaveBeenCalled();
  });

  test.each([
    { method: "GET", headers: new Headers({ authorization: `Bearer ${testSecret}` }) },
    { method: "GET", headers: new Headers({ "x-cron-secret": testSecret }) },
    { method: "POST", headers: new Headers({ authorization: `Bearer ${testSecret}` }) },
    { method: "POST", headers: new Headers({ "x-cron-secret": testSecret }) },
  ] as const)("$method accepts configured credentials", async ({ method, headers }) => {
    process.env.CRON_SECRET = testSecret;
    const response = await route[method](
      new Request(`https://unit.test/api/cron/${name}`, { method, headers })
    );
    expect(response.status).toBe(200);
    expect(job).toHaveBeenCalledTimes(1);
  });
});

const expectedCrons = [
  { path: "/api/cron/preview-cleanup", schedule: "10 3 * * *" },
  { path: "/api/cron/negotiation-sweep", schedule: "40 3 * * *" },
];

test("production Vercel config registers each authenticated GET once at the daily defaults", async () => {
  const appConfig = await Bun.file(new URL("../vercel.json", import.meta.url)).json();
  const repositoryConfig = await Bun.file(new URL("../../../vercel.json", import.meta.url)).json();
  expect(appConfig.crons).toEqual(expectedCrons);
  expect(appConfig.git.deploymentEnabled).toBe(false);
  expect(repositoryConfig.crons).toBeUndefined();
});

test("Vercel cron sync applies schedule overrides while preserving project config", () => {
  const script = fileURLToPath(new URL("../../../scripts/sync-vercel-crons.ts", import.meta.url));
  const result = Bun.spawnSync([process.execPath, script, "--print"], {
    env: {
      ...process.env,
      CRON_PREVIEW_CLEANUP_SCHEDULE: "5 4 * * *",
      CRON_NEGOTIATION_SWEEP_SCHEDULE: "15 9 * * *",
    },
  });

  expect(result.exitCode).toBe(0);
  expect(JSON.parse(result.stdout.toString())).toMatchObject({
    git: { deploymentEnabled: false },
    crons: [
      { path: "/api/cron/preview-cleanup", schedule: "5 4 * * *" },
      { path: "/api/cron/negotiation-sweep", schedule: "15 9 * * *" },
    ],
  });
});

test.each([
  [undefined, 25],
  ["7", 7],
  ["-1", 25],
] as const)("negotiation cron uses runtime batch setting %s", async (raw, expected) => {
  process.env.CRON_SECRET = testSecret;
  if (raw === undefined) delete process.env.NEGOTIATION_SWEEP_BATCH_SIZE;
  else process.env.NEGOTIATION_SWEEP_BATCH_SIZE = raw;
  const response = await negotiation.POST(
    new Request("https://unit.test/api/cron/negotiation-sweep", {
      method: "POST",
      headers: { authorization: `Bearer ${testSecret}` },
    })
  );
  expect(response.status).toBe(200);
  expect(sweep).toHaveBeenCalledWith(expected);
});

test("Vercel cron sync rejects out-of-range schedule fields", () => {
  const script = fileURLToPath(new URL("../../../scripts/sync-vercel-crons.ts", import.meta.url));
  const result = Bun.spawnSync([process.execPath, script, "--print"], {
    env: { ...process.env, CRON_PREVIEW_CLEANUP_SCHEDULE: "60 3 * * *" },
  });

  expect(result.exitCode).not.toBe(0);
  expect(result.stderr.toString()).toContain("CRON_PREVIEW_CLEANUP_SCHEDULE");
});
