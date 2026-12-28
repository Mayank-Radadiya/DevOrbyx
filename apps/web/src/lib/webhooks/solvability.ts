import { and, eq, sql } from "drizzle-orm";
import { db, issues, type Issue } from "@/db";
import { getInternalApiSecret } from "../internal-auth";
import { checkMultiRateLimit } from "../rate-limit";
import {
  parseScoredSolvability,
  RESCORE_DEBOUNCE_MS,
  shouldRescoreSolvability,
  solvabilityHash,
} from "../solvability";

const debounceSeconds = RESCORE_DEBOUNCE_MS / 1000;
const editCooldown = {
  capacity: 1,
  refillRate: 1 / debounceSeconds,
  windowSeconds: debounceSeconds,
};

type ScoreCandidate = Pick<Issue, "id" | "repoId" | "title" | "body" | "aiSolvability">;

/** Scores synced issue text and writes the result only if that text is still current. */
export async function dispatchSolvabilityScore(
  issue: ScoreCandidate,
  orgId: string,
  action: "opened" | "edited"
): Promise<void> {
  const secret = getInternalApiSecret();
  if (!secret) return;

  const body = issue.body ?? "";
  const contentHash = solvabilityHash(issue.title, body);
  if (issue.aiSolvability?.content_hash === contentHash) return;
  if (action === "edited" && !shouldRescoreSolvability(issue.aiSolvability, contentHash)) return;

  const key = `{ai-solvability}:issue:${issue.id}`;
  // The buckets are charged together, so a duplicate or debounced event uses no shared quota.
  // The reservation outlives the HTTP request and also covers failed or stale results.
  const reservation = await checkMultiRateLimit(
    [
      { key: `${key}:content:${contentHash}`, tier: editCooldown },
      { key, tier: editCooldown },
      { key: "{ai-solvability}:global", tier: "sensitive" },
    ],
    { requireRedis: true }
  );
  if (!reservation.allowed) return;

  const apiBase = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/+$/, "");
  const response = await fetch(`${apiBase}/api/internal/issues/solvability`, {
    method: "POST",
    headers: { "X-Internal-Secret": secret, "Content-Type": "application/json" },
    body: JSON.stringify({ repo_id: issue.repoId, org_id: orgId, title: issue.title, body }),
    redirect: "error",
    signal: AbortSignal.timeout(40_000),
  });
  if (!response.ok) throw new Error(`Internal scorer returned HTTP ${response.status}`);
  const score = parseScoredSolvability(await response.json());
  if (!score || score.content_hash !== contentHash) return;

  // Comparing both source fields in the UPDATE enforces the hash match atomically.
  await db
    .update(issues)
    .set({ aiSolvability: score })
    .where(
      and(
        eq(issues.id, issue.id),
        eq(issues.title, issue.title),
        eq(sql`coalesce(${issues.body}, '')`, body),
        eq(issues.state, "open")
      )
    );
}
