import { createHash } from "node:crypto";
import { z } from "zod";

// Tasks 163-165: enum validation + debounce + filter/sort helpers. NULL = unscored.

export const SOLVABILITY_SCORES = ["high", "medium", "low"] as const;
export type SolvabilityScore = (typeof SOLVABILITY_SCORES)[number];

export interface SolvabilityData {
  score: SolvabilityScore;
  reasoning?: string;
  content_hash?: string;
  scored_at?: string;
}

export const RESCORE_DEBOUNCE_MS = 5 * 60 * 1000;

export function parseSolvability(raw: unknown): SolvabilityData | null {
  if (!raw || typeof raw !== "object") return null;
  const score = (raw as Record<string, unknown>).score;
  if (score !== "high" && score !== "medium" && score !== "low") return null;
  return raw as SolvabilityData;
}

const scoredSolvabilitySchema = z.object({
  score: z.enum(SOLVABILITY_SCORES),
  reasoning: z.string().max(2000),
  content_hash: z.string().regex(/^[0-9a-f]{16}$/),
  scored_at: z.string().datetime({ offset: true }),
});

/** Validates the complete score contract returned by the internal API. */
export function parseScoredSolvability(raw: unknown) {
  const result = scoredSolvabilitySchema.safeParse(raw);
  return result.success ? result.data : null;
}

export function solvabilityHash(title: string, body = ""): string {
  return createHash("sha256").update(`${title}\n${body}`).digest("hex").slice(0, 16);
}

// Debounce: 5 edits in 1min must not fire 5 LLM rescores.
export function shouldRescoreSolvability(
  existing: SolvabilityData | null | undefined,
  newHash: string,
  now = Date.now()
): boolean {
  if (!existing || !parseSolvability(existing)) return true;
  if (existing.content_hash === newHash) return false;
  const scoredAt = existing.scored_at ? Date.parse(existing.scored_at) : NaN;
  if (!Number.isNaN(scoredAt) && now - scoredAt < RESCORE_DEBOUNCE_MS) return false;
  return true;
}

const RANK: Record<SolvabilityScore, number> = { high: 0, medium: 1, low: 2 };

export function filterSortBySolvability<T extends { aiSolvability?: SolvabilityData | null }>(
  rows: T[],
  filter: SolvabilityScore | "all"
): T[] {
  const list = filter === "all" ? [...rows] : rows.filter((r) => r.aiSolvability?.score === filter);
  return list.sort((a, b) => {
    const ra = a.aiSolvability ? RANK[a.aiSolvability.score] : 99;
    const rb = b.aiSolvability ? RANK[b.aiSolvability.score] : 99;
    return ra - rb;
  });
}
