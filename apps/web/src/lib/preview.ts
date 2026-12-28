import { and, asc, eq, gt, isNull, lt, lte, or, sql } from "drizzle-orm";
import { db, runs } from "@/db";
import { readCronLimit } from "./cron-settings";

export const PREVIEW_TTL_HOURS = 48;
const HOUR_MS = 3_600_000;
const PROVIDER_TIMEOUT_MS = 2_000;
const PROVIDER_ATTEMPTS = 3;
const DESTROY_LEASE_MS = 5 * 60_000;
// Give younger previews a turn at the next daily sweep after a persistent failure.
const FAILED_DESTROY_RETRY_MS = 26 * HOUR_MS;
// Seven waves at the maximum batch size fit the cron's 60-second duration.
const CLEANUP_CONCURRENCY = 15;
// Keep this literal predicate aligned with the partial index in migration 0086.
const trackedPreview = sql`${runs.previewCreatedAt} IS NOT NULL AND ${runs.previewStatus}
  IN ('active', 'pending', 'failed', 'teardown_pending')`;

const PREVIEW_ENV_KEYS = [
  "NEXT_PUBLIC_APP_URL",
  "NEXT_PUBLIC_DOCS_URL",
  "NEXT_PUBLIC_STATUS_PAGE_URL",
  "PREVIEW_API_URL",
] as const;

type TeardownReason = "merged" | "closed" | "expired";

/** Builds the public address reserved for a run's preview. */
export function buildPreviewUrl(runId: string): string {
  const base = process.env.PREVIEW_BASE_URL || "https://preview.devorbit.local";
  const short = runId.replace(/-/g, "").slice(0, 8);
  return `${base.replace(/\/$/, "")}/p/${short}`;
}

/** Selects the public app values the preview provider may receive. */
export function buildPreviewEnv(
  fullEnv: Record<string, string | undefined>
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of PREVIEW_ENV_KEYS) {
    const value = fullEnv[key];
    if (value !== undefined) env[key] = value;
  }
  return env;
}

async function confirmProviderOperation(
  provider: string,
  operation: "deploy" | "destroy",
  payload: { runId: string; reason?: TeardownReason; [key: string]: unknown }
): Promise<boolean> {
  // Expiration can retry a prior webhook teardown with a different payload.
  const key = [operation, payload.runId, payload.reason].filter(Boolean).join(":");
  for (let attempt = 0; attempt < PROVIDER_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(`${provider.replace(/\/$/, "")}/${operation}`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "idempotency-key": `preview-${key}`,
        },
        body: JSON.stringify(payload),
        redirect: "error",
        signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
      });
      if (response.ok && response.status !== 202) {
        const receipt: unknown = await response.json();
        if (receipt && typeof receipt === "object" && "ok" in receipt && receipt.ok === true) {
          return true;
        }
      } else {
        await response.body?.cancel();
        if (response.status < 500 && ![202, 408, 429].includes(response.status)) break;
      }
    } catch {
      // The provider may have received a timed-out request. Reuse the same operation key.
    }
    if (attempt + 1 < PROVIDER_ATTEMPTS) {
      await new Promise((resolve) => setTimeout(resolve, 100 * 2 ** attempt));
    }
  }
  console.warn("[preview] Provider did not confirm operation", { operation, runId: payload.runId });
  return false;
}

/** Provisions a preview and publishes its URL only after the provider confirms it. */
export async function provisionPreview(runId: string, branchName: string) {
  const url = buildPreviewUrl(runId);
  const env = buildPreviewEnv(process.env);
  const provider = process.env.PREVIEW_PROVIDER_URL?.trim();
  const [claimed] = await db
    .update(runs)
    .set({ previewStatus: "pending", previewCreatedAt: provider ? new Date() : null })
    .where(
      and(
        eq(runs.id, runId),
        or(
          eq(runs.previewStatus, "none"),
          eq(runs.previewStatus, "failed"),
          and(eq(runs.previewStatus, "pending"), isNull(runs.previewCreatedAt))
        )
      )
    )
    .returning({ id: runs.id });
  if (!claimed || !provider) return { ok: false as const };

  const deployed = await confirmProviderOperation(provider, "deploy", {
    runId,
    branch: branchName,
    url,
    env,
  });
  const [updated] = await db
    .update(runs)
    .set({ previewStatus: deployed ? "active" : "failed", previewUrl: deployed ? url : null })
    .where(and(eq(runs.id, runId), eq(runs.previewStatus, "pending")))
    .returning({ id: runs.id });

  if (!deployed || !updated) return { ok: false as const };
  return { ok: true as const, url, envKeys: Object.keys(env) };
}

/** Confirms teardown or leaves the preview eligible for a later sweep. */
export async function teardownPreview(runId: string, reason: TeardownReason, now = new Date()) {
  // A PR can close while deploy is in flight. Queue the destroy after the deploy request budget
  // and change status now so the in-flight provision cannot publish an active preview.
  if (reason !== "expired") {
    const [deferred] = await db
      .update(runs)
      .set({
        previewStatus: "teardown_pending",
        previewTeardownRetryAt: new Date(now.getTime() + DESTROY_LEASE_MS),
      })
      .where(
        and(
          eq(runs.id, runId),
          eq(runs.previewStatus, "pending"),
          gt(runs.previewCreatedAt, new Date(now.getTime() - DESTROY_LEASE_MS))
        )
      )
      .returning({ id: runs.id });
    if (deferred) return { runId, reason, ok: false };
  }

  // Atomically lease the row so overlapping cron and webhook requests do not race the destroy.
  const lease = new Date(now.getTime() + DESTROY_LEASE_MS);
  const [claimed] = await db
    .update(runs)
    .set({ previewStatus: "teardown_pending", previewTeardownRetryAt: lease })
    .where(
      and(
        eq(runs.id, runId),
        trackedPreview,
        or(isNull(runs.previewTeardownRetryAt), lte(runs.previewTeardownRetryAt, now))
      )
    )
    .returning({ id: runs.id });
  if (!claimed) return { runId, reason, ok: false };

  const provider = process.env.PREVIEW_PROVIDER_URL?.trim();
  const destroyed =
    !!provider && (await confirmProviderOperation(provider, "destroy", { runId, reason }));
  const [updated] = await db
    .update(runs)
    .set(
      destroyed
        ? { previewStatus: "torn_down", previewUrl: null, previewTeardownRetryAt: null }
        : { previewTeardownRetryAt: new Date(now.getTime() + FAILED_DESTROY_RETRY_MS) }
    )
    .where(and(eq(runs.id, runId), eq(runs.previewTeardownRetryAt, lease)))
    .returning({ id: runs.id });
  return { runId, reason, ok: destroyed && !!updated };
}

/** Sweeps one bounded, deterministic batch of expired previews and due teardown retries. */
export async function cleanupOrphanedPreviews(now = new Date()) {
  const ttl = readCronLimit(process.env.PREVIEW_TTL_HOURS, PREVIEW_TTL_HOURS, 8_760);
  const batchSize = readCronLimit(process.env.PREVIEW_CLEANUP_BATCH_SIZE, 50, 100);
  const cutoff = new Date(now.getTime() - ttl * HOUR_MS);
  const stale = await db
    .select({ id: runs.id })
    .from(runs)
    .where(
      and(
        trackedPreview,
        or(
          and(isNull(runs.previewTeardownRetryAt), lt(runs.previewCreatedAt, cutoff)),
          lte(runs.previewTeardownRetryAt, now)
        )
      )
    )
    .orderBy(asc(runs.previewCreatedAt), asc(runs.id))
    .limit(batchSize);

  const cleaned: string[] = [];
  for (let offset = 0; offset < stale.length; offset += CLEANUP_CONCURRENCY) {
    const batch = stale.slice(offset, offset + CLEANUP_CONCURRENCY);
    const results = await Promise.all(batch.map(({ id }) => teardownPreview(id, "expired", now)));
    for (const result of results) {
      if (result.ok) cleaned.push(result.runId);
    }
  }
  return { cleaned };
}
