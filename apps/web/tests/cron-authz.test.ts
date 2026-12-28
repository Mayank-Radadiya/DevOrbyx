import { afterEach, beforeEach, describe, expect, mock, test } from "bun:test";

const sweep = mock(async () => []);
const cleanup = mock(async () => ({ cleaned: [] }));
mock.module("@/lib/pr_negotiation", () => ({ sweepNegotiationQueue: sweep }));
mock.module("@/lib/preview", () => ({ cleanupOrphanedPreviews: cleanup }));

import * as negotiation from "@/app/api/cron/negotiation-sweep/route";
import * as preview from "@/app/api/cron/preview-cleanup/route";

const originalSecret = process.env.CRON_SECRET;
const testSecret = "batch-eight-test-cron-secret";

beforeEach(() => {
  sweep.mockClear();
  cleanup.mockClear();
});
afterEach(() => {
  if (originalSecret === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = originalSecret;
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
    { name: "bearer", headers: new Headers({ authorization: `Bearer ${testSecret}` }) },
    { name: "legacy", headers: new Headers({ "x-cron-secret": testSecret }) },
  ])("accepts configured $name credentials", async ({ headers }) => {
    process.env.CRON_SECRET = testSecret;
    const response = await route.GET(
      new Request(`https://unit.test/api/cron/${name}`, { headers })
    );
    expect(response.status).toBe(200);
    expect(job).toHaveBeenCalledTimes(1);
  });
});
