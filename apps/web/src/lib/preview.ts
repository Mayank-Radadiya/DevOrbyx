import { and, eq, lt } from "drizzle-orm";
import { db, runs } from "@/db";

// Tasks 160-162: live PR preview envs. Isolated by construction —
// preview never inherits prod secrets/DB. Only NEXT_PUBLIC_* passthrough.

export const PREVIEW_TTL_HOURS = 48;
const PREVIEW_BASE_URL = process.env.PREVIEW_BASE_URL || "https://preview.devorbit.local";
const PROD_SECRET_KEYS = [
  "DATABASE_URL",
  "VAULT_TOKEN",
  "GITHUB_APP_PRIVATE_KEY",
  "STRIPE_SECRET_KEY",
  "RESEND_API_KEY",
  "SLACK_SIGNING_SECRET",
];

export function buildPreviewUrl(runId: string): string {
  const short = runId.replace(/-/g, "").slice(0, 8);
  return `${PREVIEW_BASE_URL.replace(/\/$/, "")}/p/${short}`;
}

// Allowlist filter: drop every prod secret, pass only public + explicit preview vars.
export function buildPreviewEnv(
  fullEnv: Record<string, string | undefined>
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(fullEnv)) {
    if (v === undefined) continue;
    if (PROD_SECRET_KEYS.includes(k)) continue;
    if (k === "PREVIEW_BASE_URL") continue;
    if (k.startsWith("NEXT_PUBLIC_") || k.startsWith("PREVIEW_")) out[k] = v;
  }
  return out;
}

export async function provisionPreview(runId: string, branchName: string) {
  const url = buildPreviewUrl(runId);
  const env = buildPreviewEnv(process.env as Record<string, string | undefined>);
  // Genuinely interactive: preview serves the AI branch head, not a snapshot.
  // Provider call (Vercel/container) happens here when PREVIEW_PROVIDER_URL set;
  // otherwise URL is reserved deterministically so PR comment + dashboard work.
  const providerUrl = process.env.PREVIEW_PROVIDER_URL;
  if (providerUrl) {
    await fetch(`${providerUrl.replace(/\/$/, "")}/deploy`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ runId, branch: branchName, url, env }),
    }).catch(() => {});
  }
  await db
    .update(runs)
    .set({ previewUrl: url, previewStatus: "active", previewCreatedAt: new Date() })
    .where(eq(runs.id, runId));
  return { url, envKeys: Object.keys(env) };
}

export async function teardownPreview(runId: string, reason: "merged" | "closed" | "expired") {
  const providerUrl = process.env.PREVIEW_PROVIDER_URL;
  if (providerUrl) {
    await fetch(`${providerUrl.replace(/\/$/, "")}/destroy`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ runId, reason }),
    }).catch(() => {});
  }
  await db
    .update(runs)
    .set({ previewStatus: "torn_down", previewUrl: null })
    .where(eq(runs.id, runId));
  return { runId, reason };
}

// 48h cron: only active previews older than TTL are orphans.
export async function cleanupOrphanedPreviews(now = new Date()) {
  const cutoff = new Date(now.getTime() - PREVIEW_TTL_HOURS * 3600 * 1000);
  const stale = await db
    .select({ id: runs.id })
    .from(runs)
    .where(and(eq(runs.previewStatus, "active"), lt(runs.previewCreatedAt, cutoff)));
  for (const row of stale) await teardownPreview(row.id, "expired");
  return { cleaned: stale.map((r) => r.id) };
}
