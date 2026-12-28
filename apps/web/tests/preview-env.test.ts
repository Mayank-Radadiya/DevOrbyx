import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { runs } from "@devorbyx/db/schema";
import { type SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";

const select = mock(() => undefined as unknown);
const update = mock(() => undefined as unknown);
mock.module("@/db", () => ({ db: { select, update }, runs }));

import {
  buildPreviewEnv,
  buildPreviewUrl,
  cleanupOrphanedPreviews,
  provisionPreview,
  teardownPreview,
} from "@/lib/preview";

const runId = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const provider = "https://provider.test";
const branch = "devorbit/preview";
const originalEnv = { ...process.env };
const dialect = new PgDialect();
const writes: Array<{ runId: string; values: Partial<typeof runs.$inferInsert> }> = [];

function writesFor(id = runId) {
  return writes.filter((write) => write.runId === id).map((write) => write.values);
}
// Only the request function is exercised here. Bun also exposes fetch.preconnect.
const fetchTarget: { fetch: (...args: Parameters<typeof fetch>) => Promise<Response> } = globalThis;
const fetchProvider = spyOn(fetchTarget, "fetch");
const providerSuccess = () => Response.json({ ok: true });

beforeEach(() => {
  writes.length = 0;
  select.mockReset();
  update.mockReturnValue({
    set: (values: Partial<typeof runs.$inferInsert>) => {
      return {
        where: (condition: SQL) => ({
          returning: async () => {
            // Default to an existing preview with no in-flight deploy to defer.
            const query = dialect.sqlToQuery(condition);
            if (query.sql.includes('"preview_created_at" >')) return [];
            writes.push({ runId: String(query.params[0]), values });
            return [{ id: runId }];
          },
        }),
      };
    },
  });
  process.env.PREVIEW_PROVIDER_URL = provider;
  fetchProvider.mockReset();
  fetchProvider.mockImplementation(async () => {
    throw new Error("Unexpected network request");
  });
});

afterEach(() => {
  for (const key of ["PREVIEW_PROVIDER_URL", "PREVIEW_CLEANUP_BATCH_SIZE", "PREVIEW_TTL_HOURS"]) {
    if (originalEnv[key] === undefined) delete process.env[key];
    else process.env[key] = originalEnv[key];
  }
});

test("forwards only explicitly allowed public and preview app values", () => {
  expect(
    buildPreviewEnv({
      DATABASE_URL: "postgres://prod",
      GITHUB_APP_PRIVATE_KEY: "secret",
      NEXT_PUBLIC_APP_URL: "https://app.example",
      NEXT_PUBLIC_BYPASS_AUTH: "true",
      NEXT_PUBLIC_DATABASE_URL: "postgres://prod",
      NEXT_PUBLIC_PRIVATE_TOKEN: "private",
      PREVIEW_API_URL: "https://api.preview",
      PREVIEW_BASE_URL: "https://preview.example",
      PREVIEW_PROVIDER_URL: provider,
      PREVIEW_DATABASE_HOST: "production",
      PREVIEW_TTL_HOURS: "48",
      PREVIEW_CLEANUP_BATCH_SIZE: "50",
      PREVIEW_TOKEN: "secret",
      NODE_ENV: "production",
    })
  ).toEqual({
    NEXT_PUBLIC_APP_URL: "https://app.example",
    PREVIEW_API_URL: "https://api.preview",
  });
});

test("builds a deterministic isolated URL per run", () => {
  expect(buildPreviewUrl(runId)).toContain("/p/aaaaaaaa");
});

test("without a provider, deploy stays pending and teardown remains retryable", async () => {
  delete process.env.PREVIEW_PROVIDER_URL;

  expect(await provisionPreview(runId, branch)).toMatchObject({ ok: false });
  expect(writesFor().at(-1)?.previewStatus).toBe("pending");
  expect(await teardownPreview(runId, "closed")).toMatchObject({ ok: false });
  expect(writesFor().at(-2)?.previewStatus).toBe("teardown_pending");
  expect(writesFor().at(-1)?.previewTeardownRetryAt).toBeInstanceOf(Date);
  expect(fetchProvider).not.toHaveBeenCalled();
});

test.each([
  ["non-2xx with positive body", () => Response.json({ ok: true }, { status: 503 })],
  ["bad JSON", () => new Response("not JSON")],
  ["unconfirmed response", () => Response.json({ ok: false })],
  ["accepted but incomplete", () => Response.json({ ok: true }, { status: 202 })],
  [
    "network error",
    () => {
      throw new Error("network unavailable");
    },
  ],
] as const)("never marks deploy active after %s", async (_label, response) => {
  fetchProvider.mockImplementation(async () => response());

  expect(await provisionPreview(runId, branch)).toMatchObject({ ok: false });
  expect(writesFor().at(-1)).toMatchObject({ previewStatus: "failed" });
  expect(writesFor().some((write) => write.previewStatus === "active")).toBe(false);
  expect(fetchProvider.mock.calls.length).toBeGreaterThan(0);
  expect(fetchProvider.mock.calls.length).toBeLessThanOrEqual(3);
});

test("retries transient failures up to three requests", async () => {
  fetchProvider
    .mockRejectedValueOnce(new Error("connection reset"))
    .mockImplementationOnce(async () => new Response(null, { status: 503 }))
    .mockImplementationOnce(async () => providerSuccess());

  expect(await provisionPreview(runId, branch)).toMatchObject({ ok: true });
  expect(fetchProvider).toHaveBeenCalledTimes(3);
  expect(
    fetchProvider.mock.calls.map(([, init]) => new Headers(init?.headers).get("idempotency-key"))
  ).toEqual(Array(3).fill(`preview-deploy:${runId}`));
  expect(writesFor().at(-1)).toMatchObject({ previewStatus: "active" });
});

test("aborts hanging requests and stops after the retry budget", async () => {
  const timeout = AbortSignal.timeout.bind(AbortSignal);
  const shortTimeout = spyOn(AbortSignal, "timeout").mockImplementation(() => timeout(1));
  fetchProvider.mockImplementation(
    async (_input, init) =>
      new Promise((_resolve, reject) => {
        const signal = init?.signal;
        if (!signal) throw new Error("missing timeout");
        signal.addEventListener("abort", () => reject(signal.reason), { once: true });
      })
  );

  try {
    expect(await provisionPreview(runId, branch)).toMatchObject({ ok: false });
    expect(fetchProvider).toHaveBeenCalledTimes(3);
    expect(fetchProvider.mock.calls.every(([, init]) => init?.signal?.aborted)).toBe(true);
    expect(writesFor().at(-1)?.previewStatus).toBe("failed");
  } finally {
    shortTimeout.mockRestore();
  }
});

test("cleanup uses the configured TTL and limits by age and ID with retry-eligible rows", async () => {
  process.env.PREVIEW_TTL_HOURS = "2";
  process.env.PREVIEW_CLEANUP_BATCH_SIZE = "2";
  const where = mock((_condition: SQL) => ({ orderBy }));
  const orderBy = mock((..._ordering: SQL[]) => ({ limit }));
  const limit = mock(async (_size: number) => [{ id: runId }, { id: "failed-destroy" }]);
  select.mockReturnValue({ from: () => ({ where }) });
  fetchProvider.mockImplementation(async (_url, init) => {
    const { runId: id } = JSON.parse(String(init?.body)) as { runId: string };
    return id === runId ? providerSuccess() : new Response(null, { status: 503 });
  });

  const result = await cleanupOrphanedPreviews(new Date("2026-09-08T00:00:00Z"));

  expect(result.cleaned).toEqual([runId]);
  expect(limit).toHaveBeenCalledWith(2);
  expect(orderBy.mock.calls[0].map((column) => dialect.sqlToQuery(column).sql)).toEqual([
    '"runs"."preview_created_at" asc',
    '"runs"."id" asc',
  ]);
  const query = dialect.sqlToQuery(where.mock.calls[0][0]);
  expect(query.sql).toContain('"runs"."preview_status"');
  expect(query.sql).toContain("teardown_pending");
  expect(query.params).toEqual(["2026-09-07T22:00:00.000Z", "2026-09-08T00:00:00.000Z"]);
  expect(query.sql).toContain('"runs"."preview_teardown_retry_at" <=');
  expect(writesFor().at(-1)?.previewStatus).toBe("torn_down");
  expect(writesFor("failed-destroy").at(-2)?.previewStatus).toBe("teardown_pending");
  expect(writesFor("failed-destroy").at(-1)?.previewTeardownRetryAt).toEqual(
    new Date("2026-09-09T02:00:00Z")
  );
});

test("a later destroy can confirm a failed teardown and clear its URL", async () => {
  fetchProvider.mockImplementation(async () => new Response(null, { status: 503 }));
  expect(await teardownPreview(runId, "merged", new Date("2026-09-08T00:00:00Z"))).toMatchObject({
    ok: false,
  });
  expect(writesFor().at(-1)?.previewUrl).toBeUndefined();

  fetchProvider.mockImplementation(async () => providerSuccess());
  expect(await teardownPreview(runId, "expired", new Date("2026-09-10T00:00:00Z"))).toMatchObject({
    ok: true,
  });
  expect(writesFor().at(-1)).toMatchObject({ previewStatus: "torn_down", previewUrl: null });
});
